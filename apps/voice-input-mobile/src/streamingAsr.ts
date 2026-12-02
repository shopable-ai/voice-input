const FRAME_BYTES = 1920;
const MAX_BYTES = 16000 * 2 * 65;
const MAX_TEXT = 100000;

type Snapshot = {revision: number; text: string};
export type StreamFinal = Snapshot & {framesSent: number};
type ReadPcm = (frameBytes: number, flush: boolean) => Uint8Array<ArrayBuffer> | null;

// The deployed online protocol returns ordered deltas. Only its terminal
// message (after our stop marker) closes the utterance. It carries no coverage
// counter for the displayed partials.
export function streamAsr(
 endpoint: string,
 utteranceId: string,
 readPcm: ReadPcm,
 preview: (snapshot: Snapshot) => void,
 failed: (error: Error) => void,
 deferCloseWhileConnecting = false,
) {
 const socket = new WebSocket(endpoint);
 let live = true;
 let bytesSent = 0;
 let totalBytes: number | null = null;
 let markerSent = false;
 let text = '';
 let revision = 0;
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

 function pump() {
  if (!live || markerSent || socket.readyState !== WebSocket.OPEN) return;
  try {
   for (;;) {
    const frame = readPcm(FRAME_BYTES, totalBytes !== null);
    if (!frame) break;
    if (!frame.byteLength || frame.byteLength > FRAME_BYTES || frame.byteLength % 2 || bytesSent + frame.byteLength > MAX_BYTES) {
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
   }
  } catch { fail('stream-send-failed'); }
 }

 socket.onopen = () => {
  if (!live) return;
  clearTimeout(connectTimer);
  try {
   socket.send(JSON.stringify({mode: 'online', is_speaking: true, wav_name: utteranceId,
    wav_format: 'pcm', audio_fs: 16000, chunk_size: [5, 10, 5], chunk_interval: 10}));
   pump();
  } catch { fail('stream-init-failed'); }
 };
 socket.onmessage = event => {
  if (!live) return;
  try {
   if (typeof event.data !== 'string' || event.data.length > 600000) throw Error();
   const message = JSON.parse(event.data);
   if (!message || message.error != null || message.mode !== 'online' || message.wav_name !== utteranceId ||
       typeof message.text !== 'string' || typeof message.is_final !== 'boolean' ||
       text.length + message.text.length > MAX_TEXT || (message.is_final && !markerSent)) throw Error();
   if (!message.text && !message.is_final) return;
   text += message.text;
   ++revision;
   if (message.is_final) {
    close();
    resolveFinal({revision, text, framesSent: bytesSent / 2});
   } else preview({revision, text});
  } catch { fail('stream-contract-mismatch'); }
 };
 socket.onerror = () => fail('stream-transport-failed');
 socket.onclose = () => fail('stream-closed-before-final');

 return {
  result,
  pump,
  end(bytes: number) {
   if (!live || totalBytes !== null) return;
   totalBytes = bytes;
   pump();
  },
  cancel() { fail('stream-cancelled'); },
 };
}
