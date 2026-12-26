// This adapter consumes only the same-origin, pinned WASM bundle and model.
// The worker receives PCM in memory. No microphone data goes to the asset host.
interface Recognizer {
  id: string;
  on(event: 'result' | 'partialresult' | 'error', handler: (msg: {result?:{text?:string}}) => void): void;
  acceptWaveformFloat(samples: Float32Array, rate: number): void;
  retrieveFinalResult(): void;
  remove(): void;
}
interface Model {
  KaldiRecognizer: new (rate:number) => Recognizer;
  on(event: 'load' | 'error', handler: (msg:{result?:boolean}) => void): void;
  unregisterRecognizer(id:string): void;
  terminate(): void;
}
type VoskWindow = Window & {Vosk?: {Model:new (url:string,logLevel:number)=>Model}};
let prepared: Promise<Model> | undefined;

function loadModel(): Promise<Model> {
  return new Promise((resolve,reject) => {
    let model: Model | undefined, done = false;
    const script = document.createElement('script');
    const timer = setTimeout(fail, 45000);
    function fail() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      script.remove();
      reject(Error('offline-model-unavailable'));
      model?.terminate();
    }
    function load() {
      if (done) return;
      try {
        const vosk = (window as VoskWindow).Vosk;
        if (!vosk) return fail();
        const instance = model = new vosk.Model('/mandarin-0.22.tar.gz', -1);
        instance.on('error',fail);
        instance.on('load', msg => {
          if (!msg.result) return fail();
          done = true;
          clearTimeout(timer);
          resolve(instance);
        });
      } catch { fail(); }
    }
    if ((window as VoskWindow).Vosk) return load();
    script.src = '/vosk-0.0.8.js';
    script.onload = load;
    script.onerror = fail;
    document.head.appendChild(script);
  });
}

export async function prepareOffline() {
  prepared ??= loadModel().catch(error => {prepared = undefined; throw error;});
  await prepared;
}

export async function transcribeOffline(pcm: Uint8Array, signal: AbortSignal): Promise<string> {
  const model = await prepared;
  if (!model || signal.aborted) throw Error('offline-not-ready');
  const words = new Int16Array(pcm.buffer,pcm.byteOffset,pcm.byteLength / 2);
  const samples = Float32Array.from(words, x => x / 32768);
  return new Promise((resolve,reject) => {
    const recognizer = new model.KaldiRecognizer(16000);
    let finishing = false, settled = false;
    const parts: string[] = [];
    function finish(error?:Error) {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort',abort);
      // In 0.0.8 retrieveFinalResult also deletes the worker's recognizer.
      if (finishing) model!.unregisterRecognizer(recognizer.id);
      else recognizer.remove();
      if (error) reject(error);
      else resolve(parts.join(' '));
    }
    const abort = () => finish(Error('cancelled'));
    signal.addEventListener('abort',abort,{once:true});
    function flush() {
      if (settled || finishing) return;
      recognizer.retrieveFinalResult();
      finishing = true;
    }
    recognizer.on('error',() => finish(Error('offline-decode-failed')));
    // One batch gives one endpoint or partial event. Only an explicit tail
    // result after that event proves the whole batch was consumed.
    recognizer.on('partialresult',flush);
    recognizer.on('result', msg => {
      const text = msg.result?.text;
      if (typeof text !== 'string') return finish(Error('offline-invalid-result'));
      if (text) parts.push(text);
      if (finishing) finish();
      else flush();
    });
    try { recognizer.acceptWaveformFloat(samples,16000); }
    catch { finish(Error('offline-decode-failed')); }
  });
}
