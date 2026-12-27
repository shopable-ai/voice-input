'use strict';

// Android controller replay with a controlled capture driver, loopback WebSocket, and real SQLite.
const { randomUUID } = require('node:crypto');
const { mkdtempSync, readFileSync, rmSync, statSync } = require('node:fs');
const Module = require('node:module');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { setTimeout: delay } = require('node:timers/promises');
const { parseArgs } = require('node:util');

const FRAME_BYTES = 1920;
const BYTES_PER_MS = 32;
const MAX_PCM_BYTES = BYTES_PER_MS * 60_000;
const USAGE = 'Usage: node mobile-attempt.cjs --url ws://127.0.0.1:<port>/ --pcm <16-kHz-mono-s16le.pcm> [--pcm <next.pcm>] [--pace realtime|burst] [--format plain|h1|h2|h3|h4|nl|nn|list|todo|quote|bold]';

class ProbeError extends Error {}

function options() {
  let values;
  try {
    ({ values } = parseArgs({ options: {
      url: { type: 'string' }, pcm: { type: 'string', multiple: true },
      pace: { type: 'string', default: 'realtime' }, format: { type: 'string', default: 'plain' },
      help: { type: 'boolean' },
    } }));
  } catch { throw new ProbeError('invalid-arguments'); }
  if (values.help) return values;
  let relay;
  try { relay = new URL(values.url); } catch { throw new ProbeError('invalid-loopback-url'); }
  if (!['ws:', 'wss:'].includes(relay.protocol) || !['127.0.0.1', '[::1]', 'localhost'].includes(relay.hostname) ||
      relay.username || relay.password || relay.search || relay.hash) throw new ProbeError('invalid-loopback-url');
  if (!values.pcm?.length || !['realtime', 'burst'].includes(values.pace)) throw new ProbeError('invalid-arguments');
  return { ...values, relay };
}

function readPcm(path) {
  const validSize = bytes => bytes >= 640 && bytes <= MAX_PCM_BYTES && bytes % 2 === 0;
  try {
    const file = statSync(path);
    if (!file.isFile() || !validSize(file.size)) throw new ProbeError('invalid-pcm-size');
    const pcm = readFileSync(path);
    if (!validSize(pcm.length)) throw new ProbeError('invalid-pcm-size');
    return pcm;
  } catch (error) {
    throw error instanceof ProbeError ? error : new ProbeError('pcm-unreadable');
  }
}

function loadApp(sqliteFile, observers) {
  // Use the same TypeScript and native module shims as the mobile Node tests.
  const ts = require('typescript');
  const load = Module._load;
  const compileTs = Module._extensions['.ts'];
  const native = {
    'react-native': { Platform: { OS: 'android' } },
    'expo-crypto': { randomUUID },
    'expo/fetch': {},
    'expo-file-system': {},
    'expo-sqlite': { openDatabaseSync() {
      const db = new DatabaseSync(sqliteFile);
      return {
        execSync(sql) {
          db.exec(sql);
          if (sql === 'COMMIT') observers.commit();
        },
        getFirstSync: (sql, ...params) => db.prepare(sql).get(...params) ?? null,
        getAllSync: (sql, ...params) => db.prepare(sql).all(...params),
        runSync: (sql, ...params) => db.prepare(sql).run(...params),
        closeSync: () => db.close(),
      };
    } },
  };
  Module._load = function (request, ...args) {
    return Object.hasOwn(native, request) ? native[request] : load.call(this, request, ...args);
  };
  Module._extensions['.ts'] = (mod, filename) => {
    const source = 'const __DEV__ = false;\n' + readFileSync(filename, 'utf8');
    const { outputText } = ts.transpileModule(source, {
      fileName: filename,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    mod._compile(outputText, filename);
  };
  try {
    const streaming = require('../../src/streamingAsr.ts');
    const streamAsr = streaming.streamAsr;
    streaming.streamAsr = (endpoint, attemptId, ...args) => {
      const { final, failure } = observers.streamStart(attemptId);
      const stream = streamAsr(endpoint, attemptId, ...args);
      void stream.result.then(final, failure);
      return stream;
    };
    return {
      ...require('../../src/controller.ts'), ...require('../../src/storage.ts'),
      ...require('../../src/core.ts'), ...require('../../src/asr.ts'),
    };
  } finally {
    Module._load = load;
    if (compileTs) Module._extensions['.ts'] = compileTs;
    else delete Module._extensions['.ts'];
  }
}

class ControlledCapture {
  load(pcm) {
    this.pcm = pcm;
    this.finalizedBytes = this.offset = this.available = 0;
  }

  async prepare() { return true; }
  configure(pcmAvailable) { this.pcmAvailable = pcmAvailable; }
  async start() { return 'file:///controlled-capture.pcm'; }
  listen() {}
  unlisten() {}
  cleanup() { this.pcmAvailable = null; }

  expose(bytes) {
    this.available = bytes;
    this.pcmAvailable?.();
  }

  async stop() {
    this.finalizedBytes = this.pcm.length;
    return 'file:///controlled-capture.pcm';
  }

  readPcmFrame(size, flush) {
    const available = (flush ? this.finalizedBytes : this.available) - this.offset;
    if (available <= 0 || (!flush && available < size)) return null;
    const end = this.offset + Math.min(size, available);
    const frame = this.pcm.subarray(this.offset, end);
    this.offset = end;
    return frame;
  }
}

async function feed(driver, pace, done) {
  // Keep the last frame (possibly short) in the driver until stop finalizes it.
  const liveBytes = Math.floor((driver.pcm.length - 1) / FRAME_BYTES) * FRAME_BYTES;
  if (pace === 'burst') {
    driver.expose(liveBytes);
    return true;
  }
  const start = performance.now();
  const waitFor = bytes => Promise.race([
    delay(Math.max(0, start + bytes / BYTES_PER_MS - performance.now()), true), done,
  ]);
  for (let bytes = FRAME_BYTES; bytes <= liveBytes; bytes += FRAME_BYTES) {
    if (!(await waitFor(bytes))) return false;
    driver.expose(bytes);
  }
  return waitFor(driver.pcm.length);
}

function observeSocket(NativeSocket, relay, endpoint, getAttempt, trace, sockets) {
  return class extends NativeSocket {
    constructor(requested) {
      if (requested !== endpoint) throw new ProbeError('unexpected-app-endpoint');
      // Plaintext is a loopback-only transport substitution outside app code.
      super(relay.href);
      const attempt = getAttempt();
      this.attempt = attempt;
      sockets.add(this);
      this.addEventListener('close', () => sockets.delete(this), { once: true });
      this.addEventListener('message', ({ data }) => {
        if (typeof data !== 'string' || data.length > 600_000) return;
        let message;
        try { message = JSON.parse(data); } catch { return; }
        if (message?.is_final === true) {
          trace(attempt, 'final_received', { id_matches: message.wav_name === attempt.id });
        }
        if (message?.error != null) trace(attempt, 'server_error');
      });
    }

    send(payload) {
      const attempt = this.attempt;
      super.send(payload);
      if (typeof payload !== 'string') {
        attempt.sent += payload.byteLength;
        if (attempt.sent === attempt.driver.finalizedBytes) {
          trace(attempt, 'tail_sent', { bytes: payload.byteLength, total_pcm_bytes: attempt.sent });
        }
        return;
      }
      const control = JSON.parse(payload);
      if (control.is_speaking === true) {
        if (control.wav_name !== attempt.id) throw new ProbeError('unexpected-wav-name');
        trace(attempt, 'init_sent');
        attempt.ready.resolve(true);
      } else if (control.is_speaking === false) {
        trace(attempt, 'marker_sent', { total_pcm_bytes: attempt.sent });
      }
    }
  };
}

const LIFECYCLE = ['init_sent', 'release', 'mic_released', 'tail_sent', 'marker_sent', 'final_received',
  'final_validated', 'final_accepted', 'sqlite_transaction_return', 'sqlite_readback', 'completion_feedback'];

function orderedSuccess(attempt) {
  let previous = 0;
  for (const event of LIFECYCLE) {
    const occurrences = attempt.events.get(event);
    if (!occurrences || occurrences[0] <= previous || (event !== 'final_received' && occurrences.length !== 1)) return false;
    previous = occurrences[0];
  }
  return attempt.readbackOk && attempt.final?.framesSent * 2 === attempt.driver.pcm.length && attempt.localFeedbackOk;
}

async function run({ relay, pcm: paths, pace, format }, sqliteFile) {
  const nativeSocket = globalThis.WebSocket;
  const sockets = new Set();
  let current, store, reader, controller, seq = 0;
  const trace = (attempt, event, details = {}) => {
    const line = { source: 'mobile', mono_ns: process.hrtime.bigint().toString(), seq: ++seq, event,
      attempt_id: attempt?.id ?? null, segment_index: attempt?.index ?? null, ...details };
    if (attempt) {
      const occurrences = attempt.events.get(event) ?? [];
      occurrences.push(seq);
      attempt.events.set(event, occurrences);
    }
    process.stdout.write(JSON.stringify(line) + '\n');
  };
  const streamFailureCodes = new Set(['stream-connect-timeout', 'stream-send-failed', 'stream-init-failed',
    'stream-contract-mismatch', 'stream-transport-failed', 'stream-closed-before-final', 'stream-cancelled']);
  const app = loadApp(sqliteFile, {
    streamStart(id) {
      const attempt = current;
      attempt.id = id;
      return {
        final(final) {
          attempt.final = final;
          trace(attempt, 'final_validated', { frames_sent: final.framesSent, revision: final.revision });
        },
        failure(error) {
          trace(attempt, 'stream_failed', { reason: streamFailureCodes.has(error.message) ? error.message : 'stream-failed' });
        },
      };
    },
    commit: () => { if (current?.committing) trace(current, 'sqlite_transaction_return'); },
  });
  if (!app.FORMATS.includes(format) || format === 'cancel') throw new ProbeError('invalid-format');
  let endpoint;
  try { endpoint = app.resolveAsrRoute(relay.href.replace(/^ws:/, 'wss:')).endpoint; }
  catch { throw new ProbeError('invalid-loopback-url'); }
  globalThis.WebSocket = observeSocket(nativeSocket, relay, endpoint, () => current, trace, sockets);
  try {
    store = new app.Store();
    reader = new DatabaseSync(sqliteFile, { readOnly: true });
    const snapshot = reader.prepare('SELECT * FROM vi_voice_snapshot WHERE operation_id=?');
    const document = reader.prepare('SELECT * FROM vi_document WHERE id=?');
    const commitOriginal = store.commitOriginal.bind(store);
    const operation = store.journal.operation.bind(store.journal);
    const reserve = store.journal.reserve.bind(store.journal);
    store.journal.reserve = (...args) => {
      const row = reserve(...args);
      current.operationId = row.id;
      return row;
    };
    store.commitOriginal = (candidate, context) => {
      trace(current, 'final_accepted', { format, revision: candidate.finalRevision });
      current.candidate = candidate;
      current.sequence = context.identity.sequence;
      current.identityMatches = context.identity.attemptId === current.id && candidate.text === current.final?.text &&
        candidate.finalRevision === current.final?.revision && candidate.formatIntent === format;
      current.committing = true;
      try {
        const result = commitOriginal(candidate, context);
        current.awaitingReadback = true;
        return result;
      } finally { current.committing = false; }
    };
    store.journal.operation = id => {
      const row = operation(id);
      const attempt = current;
      if (attempt?.awaitingReadback && id === attempt.candidate.operationId) {
        attempt.awaitingReadback = false;
        const { before, candidate } = attempt;
        const after = document.get(before.id);
        const saved = snapshot.get(id);
        const inserted = app.renderAppend(before.body, format, candidate.text);
        attempt.readbackOk = Boolean(attempt.identityMatches && row?.status === 'COMMITTED' && row.seq === attempt.sequence &&
          after?.body === before.body + inserted && after.revision === before.revision + 1 &&
          after.resolved_seq === row.seq && after.last_voice_op === id && saved?.raw_text === candidate.text &&
          saved.format_intent === format && saved.final_revision === candidate.finalRevision && saved.inserted_text === inserted);
        trace(attempt, 'sqlite_readback', { ok: attempt.readbackOk, document_revision: after?.revision ?? null });
      }
      return row;
    };
    // One controller and journal for the whole sequence, with one capture loaded at a time.
    const driver = new ControlledCapture();
    controller = new app.LocalVoiceController(store, driver,
      view => { current.phase = view.phase; }, () => current.done.resolve(false), undefined, {
        holdCapture: async () => {}, releaseCapture: () => {},
        emit(event) {
          if (event.kind === 'stop') {
            trace(current, 'mic_released', { evidence: event.evidenceLevel, pcm_bytes: driver.finalizedBytes });
          } else if (event.kind === 'local') {
            current.localFeedbackOk = Boolean(current.readbackOk && event.segmentId === current.candidate?.operationId &&
              event.evidenceLevel === 'LOCAL_COMMITTED');
            trace(current, 'completion_feedback', { after_verified_readback: current.localFeedbackOk, evidence: event.evidenceLevel });
          } else if (event.kind !== 'start') {
            trace(current, 'feedback', { kind: event.kind, reason: event.reasonCode });
          }
        },
      });
    const settings = { ...app.DEFAULT_SETTINGS, endpoint, authorized: true };
    let committed = 0, invalid = 0;
    for (const [offset, path] of paths.entries()) {
      driver.load(readPcm(path));
      const attempt = { index: offset + 1, driver, sent: 0, phase: 'idle', events: new Map(),
        ready: Promise.withResolvers(), done: Promise.withResolvers(), before: store.document() };
      current = attempt;
      if (controller.begin(settings)) {
        if ((await Promise.race([attempt.ready.promise, attempt.done.promise])) &&
            (await feed(driver, pace, attempt.done.promise))) {
          trace(attempt, 'release');
          await controller.finish(format);
        }
        await attempt.done.promise;
      }
      const after = store.document();
      const operationStatus = attempt.operationId ? operation(attempt.operationId)?.status ?? null : null;
      const ok = attempt.phase === 'committed'
        ? orderedSuccess(attempt)
        : operationStatus !== 'COMMITTED' && after.body === attempt.before.body && after.revision === attempt.before.revision &&
          !attempt.events.has('completion_feedback');
      if (attempt.phase === 'committed') committed++;
      if (!ok) invalid++;
      trace(attempt, 'attempt_done', { outcome: attempt.phase, operation_status: operationStatus, verified: ok });
    }
    trace(null, 'summary', { attempts: paths.length, committed, invalid });
    return invalid ? 2 : committed === paths.length ? 0 : 1;
  } finally {
    try { await controller?.dispose(); }
    finally {
      for (const socket of sockets) socket.close();
      globalThis.WebSocket = nativeSocket;
      try { reader?.close(); } finally { store?.close(); }
    }
  }
}

async function main() {
  const args = options();
  if (args.help) { process.stdout.write(USAGE + '\n'); return 0; }
  const dir = mkdtempSync(join(tmpdir(), 'r25a-mobile-attempt-'));
  try { return await run(args, join(dir, 'draft.sqlite')); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}

main().then(code => { process.exitCode = code; }, error => {
  const reason = error instanceof ProbeError ? error.message : 'probe-runtime-failed';
  process.stderr.write(reason + '\n' + USAGE + '\n');
  process.exitCode = 2;
});
