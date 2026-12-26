'use strict';

const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {setTimeout: delay} = require('node:timers/promises');

const STREAM_URL = 'wss://text-refinement-asr.example.test/online';
const MODEL_ROUTE = '/__voice_refinement/mac96';

function installFixture({streamUrl, modelRoute, focusedReceiver = false, loopbackRoutes = {}}) {
  const audit = window.textRefinementAudit = {
    queued: [], recordings: [], errors: [], model: [], deliveries: [], clipboardWrites: [], microphone: 0,
    holdResponse: false, releaseResponse: null,
  };
  // Capture the exact strings the app hands to the clipboard without
  // overwriting the workstation's shared clipboard.
  navigator.clipboard.writeText = async text => { audit.clipboardWrites.push(text); };
  // Reuse the app's recorder, AudioWorklet and streaming final handling. Only
  // the input audio source and the FunASR peer are substituted.
  navigator.mediaDevices.getUserMedia = async () => {
    audit.microphone++;
    const context = new AudioContext();
    const destination = context.createMediaStreamDestination();
    if (audit.sample) {
      // Feed a repository WAV through the Web Audio recorder without playing it on speakers.
      const source = context.createBufferSource();
      source.buffer = await context.decodeAudioData(Uint8Array.from(atob(audit.sample), c => c.charCodeAt(0)).buffer);
      source.connect(destination);
      const track = destination.stream.getAudioTracks()[0];
      const stop = track.stop.bind(track);
      track.stop = () => { stop(); source.stop(); void context.close(); };
      audit.finished = false;
      source.onended = () => { audit.finished = true; };
      await context.resume();
      source.start(context.currentTime + 0.25);
      return destination.stream;
    }
    const tone = context.createOscillator();
    const gain = context.createGain();
    const track = destination.stream.getAudioTracks()[0];
    const stop = track.stop.bind(track);
    track.stop = () => { stop(); tone.stop(); void context.close(); };
    gain.gain.value = 0.08;
    if (audit.pause) {
      gain.gain.setValueAtTime(0, context.currentTime + 5);
      gain.gain.setValueAtTime(0.08, context.currentTime + 6);
    }
    tone.connect(gain).connect(destination);
    tone.start();
    await context.resume();
    return destination.stream;
  };

  const NativeSocket = window.WebSocket;
  window.WebSocket = class extends NativeSocket {
    constructor(url, protocols) {
      const local = loopbackRoutes[String(url)];
      if (local) {
        const socket = new NativeSocket(local, protocols);
        const row = {url: String(url), bytes: 0, stopped: false, replies: [], frames: 0, ends: 0};
        audit.recordings.push(row);
        const send = socket.send.bind(socket);
        socket.send = frame => {
          if (typeof frame === 'string') {
            const control = JSON.parse(frame);
            if (control.is_speaking) { row.id = control.wav_name; row.startMs = performance.now(); }
            else { row.stopped = true; row.ends++; }
          } else {
            row.bytes += frame.byteLength;
            row.frames++;
            row.lastMs = Math.round(performance.now() - row.startMs);
            row.firstMs ??= row.lastMs;
          }
          send(frame);
        };
        socket.addEventListener('message', e => row.replies.push({...JSON.parse(e.data), afterStop: row.stopped}));
        return socket;
      }
      if (String(url) !== streamUrl) return new NativeSocket(url, protocols);
      return new class {
        readyState = NativeSocket.CONNECTING;
        recording = {bytes: 0, stopped: false};
        constructor() {
          audit.recordings.push(this.recording);
          queueMicrotask(() => {
            if (this.readyState !== NativeSocket.CONNECTING) return;
            this.readyState = NativeSocket.OPEN;
            this.onopen?.(new Event('open'));
          });
        }
        close() { this.readyState = NativeSocket.CLOSED; }
        send(message) {
          const row = this.recording;
          if (typeof message !== 'string') {
            if (!row.id || row.stopped || !message.byteLength || message.byteLength > 1920 || message.byteLength % 2) {
              audit.errors.push('Invalid PCM frame or stream order');
            }
            row.bytes += message.byteLength;
            return;
          }
          const control = JSON.parse(message);
          if (control.is_speaking === true && !row.id) {
            if (control.mode !== 'online' || control.wav_format !== 'pcm' || control.audio_fs !== 16000 || !control.wav_name) {
              audit.errors.push('Invalid streaming start');
            }
            row.id = control.wav_name;
            return;
          }
          if (control.is_speaking !== false || row.stopped || row.bytes <= 640 || !audit.queued.length) {
            audit.errors.push('Invalid streaming stop or missing queued final');
            return;
          }
          row.stopped = true;
          row.final = audit.queued.shift();
          queueMicrotask(() => {
            const data = JSON.stringify({mode: 'online', wav_name: row.id, text: row.final,
              is_final: true, through_samples: row.bytes / 2});
            this.onmessage?.({data});
            this.onmessage?.({data});
          });
        }
      }();
    }
  };

  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (url.origin === location.origin && /^\/voice-input\/(asr|receiver)-discovery\.json$/.test(url.pathname)) {
      return Response.json(url.pathname.includes('/asr-') ? {version: 1, services: []} : {version: 1, candidates: []});
    }
    if (focusedReceiver && url.origin === location.origin && url.pathname.startsWith('/voice-input/receiver/')) {
      return nativeFetch(input, init);
    }
    if (url.origin === location.origin && url.pathname === '/voice-input/receiver/binding') {
      return Response.json(null);
    }
    if (url.pathname.startsWith('/voice-input/receiver/')) {
      audit.deliveries.push({method, path: url.pathname});
      throw new Error('Unexpected computer delivery request in unpaired local fixture');
    }
    if (url.origin !== location.origin || url.pathname !== modelRoute || method !== 'POST') return nativeFetch(input, init);

    const wire = JSON.parse(init.body);
    const request = JSON.parse(wire.messages[1].content);
    const started = performance.now();
    const row = {model: wire.model, schema: request.schema, identity: request.identity, data: request.data,
      browserBearer: new Headers(init.headers).has('authorization'), started};
    if (audit.holdResponse) init.signal?.addEventListener('abort', () => { row.abortedAt = performance.now(); }, {once: true});
    audit.model.push(row);
    try {
      const response = await nativeFetch(input, init);
      const envelope = await response.clone().json();
      row.bridgeStatus = response.status;
      row.gatewayStatus = envelope.status;
      row.elapsedMs = Math.round(performance.now() - started);
      if (envelope.status === 200) {
        try {
          const outer = JSON.parse(envelope.body);
          row.response = {model: outer.model, candidate: JSON.parse(outer.choices[0].message.content)};
        } catch { row.invalidCandidate = true; }
      }
      if (audit.holdResponse) {
        audit.holdResponse = false;
        row.held = true;
        // After the genuine reply arrives, let the test deliver it to the app
        // late even if the app aborts. No extra network call is made.
        await new Promise(resolve => { audit.releaseResponse = resolve; });
        audit.releaseResponse = null;
        row.released = true;
      }
      return response;
    } catch (error) {
      row.failure = error.name;
      row.elapsedMs = Math.round(performance.now() - started);
      throw error;
    }
  };
}

async function until(read, predicate, label, timeout = 10000) {
  const stopAt = Date.now() + timeout;
  do {
    const state = await read();
    if (predicate(state)) return state;
    await delay(80);
  } while (Date.now() < stopAt);
  assert.fail('Timed out waiting for ' + label);
}

function gatewayReader({host, allowFaults}) {
  assert.match(host, /^[a-zA-Z0-9][a-zA-Z0-9.-]*$/);
  const control = (method, route) => JSON.parse(execFileSync('ssh', ['-T', '-o', 'BatchMode=yes',
    '-o', 'ConnectTimeout=5', host,
    'cd "$HOME/Library/Application Support/VoiceInput-LAN-Refinement" && ' +
      'curl --max-time 5 -fsS --unix-socket control.sock -X ' + method + ' http://localhost' + route,
  ], {encoding: 'utf8', timeout: 12000}));
  return {
    read: () => control('GET', '/stats'),
    arm(mode) {
      assert.ok(allowFaults, 'Fault controls require the coordinated gateway window');
      assert.ok(['busy', 'bad-schema', 'late'].includes(mode));
      assert.equal(control('POST', '/arm/' + mode).armed.mode, mode);
    },
    disarm(ownedMode) {
      if (ownedMode && control('GET', '/stats').armed?.mode === ownedMode) control('POST', '/disarm');
    },
  };
}

module.exports = {installFixture, gatewayReader, until, STREAM_URL, MODEL_ROUTE};
