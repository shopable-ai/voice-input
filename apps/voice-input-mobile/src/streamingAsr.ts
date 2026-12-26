const FRAME_BYTES = 1920;
const MAX_BYTES = 16000 * 2 * 65;
const IAT_MAX_BYTES = 16000 * 2 * 60;
const MAX_TEXT = 100000;

type Snapshot = {revision: number; text: string};
export type StreamFinal = Snapshot & {framesSent: number};
type ReadPcm = (frameBytes: number, flush: boolean) => Uint8Array<ArrayBuffer> | null;

// The online protocol returns ordered deltas. An early terminal can only
// close an utterance once its declared sample coverage matches the stopped recording.
export function streamAsr(
 endpoint: string,
 utteranceId: string,
 readPcm: ReadPcm,
 preview: (snapshot: Snapshot) => void,
 failed: (error: Error) => void,
 deferCloseWhileConnecting = false,
 onStopSent?: (samples: number) => void,
 onOpen?: () => void,
 connectedSocket?: WebSocket,
 xfyunIat = false,
) {
 const socket = connectedSocket ?? new WebSocket(endpoint);
 const maxBytes = xfyunIat ? IAT_MAX_BYTES : MAX_BYTES;
 let live = true;
 let headerSent = false;
 let bytesSent = 0;
 let totalBytes: number | null = null;
 let markerSent = false;
 let snapshotMode: boolean | undefined = xfyunIat ? true : undefined;
 let text = '';
 let revision = 0;
 let coveredFinal: {delta: string; samples: number; revision: number} | null = null;
 let uncoveredFinal: string | null = null;
 let resolveFinal!: (final: StreamFinal) => void;
 let rejectFinal!: (error: Error) => void;
 const result = new Promise<StreamFinal>((resolve, reject) => {
  resolveFinal = resolve;
  rejectFinal = reject;
 });
 void result.catch(() => {});
 const connectTimer = setTimeout(() => fail('stream-connect-timeout'), 5000);

 function close() {
  live = false;
  clearTimeout(connectTimer);
  socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
  const closeSocket = () => { try { socket.close(); } catch {} };
  if (deferCloseWhileConnecting && socket.readyState === WebSocket.CONNECTING) {
   // React Native Android registers the native socket only after upgrading.
   // A pre-upgrade close cannot close it. Send nothing if it opens later.
   socket.onopen = closeSocket;
  } else closeSocket();
 }

 function fail(reason: string) {
  if (!live) return;
  close();
  const error = Error(reason);
  rejectFinal(error);
  failed(error);
 }

 function finish() {
  close();
  resolveFinal({revision, text, framesSent: bytesSent / 2});
 }

 function pump() {
  if (!live || !headerSent || markerSent || socket.readyState !== WebSocket.OPEN) return;
  try {
   for (;;) {
    const frame = readPcm(FRAME_BYTES, totalBytes !== null);
    if (!frame) break;
    if (!frame.byteLength || frame.byteLength > FRAME_BYTES || frame.byteLength % 2 || bytesSent + frame.byteLength > (totalBytes ?? maxBytes)) {
     throw Error('invalid-stream-pcm');
    }
    // The file adapter returns a view whose underlying buffer may be larger.
    socket.send(frame);
    bytesSent += frame.byteLength;
   }
   if (totalBytes !== null) {
    if (totalBytes !== bytesSent) throw Error('stream-capture-incomplete');
    socket.send(JSON.stringify({is_speaking: false}));
    markerSent = true;
    try { onStopSent?.(bytesSent / 2); } catch {}
    if (live && coveredFinal?.samples === bytesSent / 2 && coveredFinal.revision === revision) finish();
   }
  } catch { fail('stream-send-failed'); }
 }

 function opened() {
  if (!live || headerSent) return;
  clearTimeout(connectTimer);
  try {
   socket.send(JSON.stringify({mode: 'online', is_speaking: true, wav_name: utteranceId,
    wav_format: 'pcm', audio_fs: 16000, chunk_size: [5, 10, 5], chunk_interval: 10, text_mode: 'snapshot'}));
   headerSent = true;
   try { onOpen?.(); } catch {}
   pump();
  } catch { fail('stream-init-failed'); }
 }
 socket.onopen = opened;
 socket.onmessage = event => {
  if (!live) return;
  try {
   if (typeof event.data !== 'string' || event.data.length > 600000) throw Error();
   const message = JSON.parse(event.data);
   if (!message || message.error != null || message.mode !== 'online' || message.wav_name !== utteranceId ||
       typeof message.text !== 'string' || typeof message.is_final !== 'boolean') throw Error();
   const throughSamples = message.through_samples;
   // Never reinterpret a full draft as a delta, or allow a missing mode on
   // the terminal frame to bypass the snapshot coverage check.
   const snapshot = message.text_mode === 'snapshot';
   snapshotMode ??= snapshot;
   if (snapshot !== snapshotMode) throw Error();
   // Adapters that negotiate snapshots can revise earlier draft words. Only a
   // post-stop snapshot covering every sample can be delivered as final text.
   if (snapshot) {
    if (message.text.length > MAX_TEXT || (message.is_final && (!markerSent || throughSamples !== bytesSent / 2))) throw Error();
    if (!message.is_final && text === message.text) return;
    text = message.text;
    ++revision;
    if (message.is_final) finish();
    else preview({revision, text});
    return;
   }
   if (message.is_final && throughSamples !== undefined &&
       (!Number.isSafeInteger(throughSamples) || throughSamples < 0 || throughSamples > bytesSent / 2)) throw Error();
   if (message.is_final) {
    if (throughSamples === undefined && message.text === uncoveredFinal) return;
    if (throughSamples !== undefined && coveredFinal) {
     // Replayed terminals can arrive after a newer partial or terminal delta.
     if (throughSamples < coveredFinal.samples) return;
     if (throughSamples === coveredFinal.samples) {
      if (message.text !== coveredFinal.delta) throw Error();
      return;
     }
    }
   }
   if (!message.text && !message.is_final) return;
   if (text.length + message.text.length > MAX_TEXT) throw Error();
   text += message.text;
   ++revision;
   if (message.is_final) {
    if (markerSent && (throughSamples === undefined || throughSamples === bytesSent / 2)) {
     finish();
     return;
    }
    if (throughSamples === undefined) uncoveredFinal = message.text;
    else coveredFinal = {delta: message.text, samples: throughSamples, revision};
   }
   preview({revision, text});
  } catch { fail('stream-contract-mismatch'); }
 };
 socket.onerror = () => fail('stream-transport-failed');
 socket.onclose = event => fail(event?.code===1013?'stream-overloaded':'stream-closed-before-final');
 if (connectedSocket) queueMicrotask(() => {
  if (socket.readyState === WebSocket.OPEN) opened();
  else fail('stream-closed-before-final');
 });

 return {
  result,
  pump,
  end(bytes: number) {
   if (!live || totalBytes !== null) return;
   if (!Number.isSafeInteger(bytes) || bytes % 2 || bytes < bytesSent || bytes > maxBytes) return fail('stream-send-failed');
   totalBytes = bytes;
   pump();
  },
  cancel() { fail('stream-cancelled'); },
 };
}
