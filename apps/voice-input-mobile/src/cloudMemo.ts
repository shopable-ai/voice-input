import {hasDictationText} from './dictationText';
import type {OfflineFinal, OfflinePreview} from './offlinePreview';

// SE01e controlled, one instance per owner. The trusted host supplies the current
// safety decision (including opt-in, lock, visibility and authorization), calls
// cancel on interruption even between buffers, and disposes on disable/user change.
type Mode = 'hold' | 'tap';
type Access = 'blocked' | 'locked-hold' | 'locked-hold-and-tap' | 'owner-unlocked';
type Outcome = 'saved' | 'cancelled' | 'blocked' | 'timeout' | 'invalid-pcm' |
  'no-live-speech' | 'incomplete' | 'unavailable';

interface Host {
  access(): Access;
  caption(text: string): void;
  // Inject only the offline algorithms. Always pass a decoder explicitly so
  // neither the preview nor the tail can select a default engine.
  offline: {OfflinePreview: typeof OfflinePreview; OfflineFinal: typeof OfflineFinal};
  decode(pcm: Uint8Array, signal: AbortSignal): Promise<string>;
}

export interface CloudMemoSession {
  // Byte positions count raw 16 kHz mono PCM16LE from the start of this utterance.
  // Callers retain their input buffers. totalBytes includes any last drained samples.
  push(offset: number, pcm: Uint8Array): boolean;
  finish(totalBytes: number, tail?: Uint8Array): Promise<Outcome>;
  cancel(): void;
  readonly result: Promise<Outcome>;
}

// Bounds for this in-memory trial only.
const LIVE_MS = 10_000;
const FINAL_MS = 8_000;
const RETAIN_MS = 60_000;
const PCM_LIMIT = LIVE_MS * 32;
const TEXT_LIMIT = 512;
const HEADER = 44; // OfflinePreview addresses PCM relative to a WAV header.

export function createCloudMemo(host: Host) {
  let disposed = false;
  let current: CloudMemoSession | undefined;
  let pending: {text: string; expires: number; timer: ReturnType<typeof setTimeout>} | undefined;

  function access(): Access {
    try { return host.access(); } catch { return 'blocked'; }
  }

  function forget() {
    if (pending) clearTimeout(pending.timer);
    pending = undefined;
  }

  function expire() {
    if (pending && performance.now() >= pending.expires) forget();
  }

  function retain(text: string) {
    const timer = setTimeout(() => {
      if (pending?.timer === timer) forget();
    }, RETAIN_MS);
    pending = {text, expires: performance.now() + RETAIN_MS, timer};
  }

  function begin(mode: Mode): CloudMemoSession | null {
    expire();
    function permitted() {
      const gate = access();
      return (mode === 'hold' && (gate === 'locked-hold' || gate === 'locked-hold-and-tap')) ||
        (mode === 'tap' && gate === 'locked-hold-and-tap');
    }
    if (disposed || current || pending || !permitted() || typeof host.decode !== 'function' ||
        typeof host.offline?.OfflinePreview !== 'function' || typeof host.offline?.OfflineFinal !== 'function') return null;

    const recognize = host.decode.bind(host);
    const abort = new AbortController();
    let phase: 'live' | 'closing' | 'ended' = 'live';
    let deadline = performance.now() + LIVE_MS;
    let resolve!: (outcome: Outcome) => void;
    const result = new Promise<Outcome>(done => { resolve = done; });
    let pcm = new Uint8Array(PCM_LIMIT);
    let length = 0;
    let decoding: Uint8Array | undefined;
    const file = {
      offset: HEADER,
      get size() { return HEADER + length; },
      readBytesSync(count: number) {
        const start = this.offset - HEADER;
        this.offset += count;
        return pcm.slice(start, Math.min(start + count, length));
      },
    };

    function end(outcome: Outcome) {
      if (phase === 'ended') return;
      const hide = phase === 'live';
      phase = 'ended';
      clearTimeout(timer);
      preview?.close();
      preview = undefined;
      final.clear();
      pcm.fill(0);
      pcm = new Uint8Array(0);
      decoding?.fill(0);
      if (outcome !== 'saved') abort.abort();
      if (hide) hideCaption();
      current = undefined;
      resolve(outcome);
    }

    function valid() {
      if (phase === 'ended') return false;
      if (performance.now() >= deadline) { end('timeout'); return false; }
      if (!permitted()) { end('blocked'); return false; }
      return true;
    }

    function hideCaption() {
      try { host.caption(''); } catch { end('unavailable'); }
    }

    // OfflinePreview tolerates transient errors. Here an unavailable decoder
    // invalidates the utterance, including a previously recognized prefix.
    async function decode(bytes: Uint8Array, signal: AbortSignal) {
      if (!valid()) throw Error('cancelled');
      if (bytes.every(b => b === 0)) return ''; // Same all-zero gate as OfflineWorker.
      decoding = bytes;
      try {
        const text = await recognize(bytes, signal);
        if (!valid()) throw Error('cancelled');
        if (typeof text !== 'string' || text.length > TEXT_LIMIT) throw Error('invalid-result');
        return hasDictationText(text) ? text : '';
      } catch {
        end('unavailable');
        throw Error('unavailable');
      } finally { decoding = undefined; }
    }

    const final = new host.offline.OfflineFinal(decode);
    let preview: OfflinePreview | undefined = new host.offline.OfflinePreview(file, abort.signal, text => {
      if (phase !== 'live' || !valid()) return;
      try { host.caption(text); } catch { end('unavailable'); }
    }, decode, final);
    let timer = setTimeout(() => { if (phase === 'live') end('timeout'); }, LIVE_MS);

    function append(offset: number, bytes: Uint8Array) {
      if (offset !== length || !(bytes instanceof Uint8Array) || !bytes.length ||
          bytes.length % 2 || length + bytes.length > PCM_LIMIT) {
        end('invalid-pcm');
        return false;
      }
      pcm.set(bytes, length);
      length += bytes.length;
      return true;
    }

    async function finalize(draining: Promise<void> | null, hadLive: boolean) {
      try {
        await draining;
        if (!valid()) return;
        // OfflineFinal byte-checks the live prefix, skips a quiet tail and
        // decodes only uncovered samples. Never use display text as a final.
        const text = await final.finish(pcm.subarray(0, length), abort.signal, hadLive);
        if (!valid()) return;
        if (!hasDictationText(text) || text.length > TEXT_LIMIT) return end('incomplete');
        retain(text);
        end('saved');
      } catch { end('incomplete'); }
    }

    current = {
      result,
      push(offset, bytes) {
        if (phase !== 'live' || !valid() || !append(offset, bytes)) return false;
        preview?.pump();
        return !abort.signal.aborted;
      },
      finish(totalBytes, tail) {
        if (phase !== 'live' || !valid() || !preview) return result;
        phase = 'closing';
        const hadLive = preview.hadLiveCaption;
        const draining = preview.close();
        preview = undefined;
        hideCaption();
        if (!valid() || (tail?.length && !append(length, tail))) return result;
        if (totalBytes !== length) end('invalid-pcm');
        else if (!hadLive) end('no-live-speech');
        else {
          clearTimeout(timer);
          deadline = performance.now() + FINAL_MS;
          timer = setTimeout(() => end('timeout'), FINAL_MS);
          void finalize(draining, hadLive);
        }
        return result;
      },
      cancel() { end('cancelled'); },
    };
    return current;
  }

  // Only give the lock surface begin(). Unlocking alone never reads a memo.
  function resumeByOwner() {
    expire();
    if (!pending || access() !== 'owner-unlocked') return null;
    const text = pending.text;
    forget();
    return text;
  }

  function dispose() {
    disposed = true;
    current?.cancel();
    forget();
  }

  return {begin, resumeByOwner, dispose};
}
