import { AudioModule, getRecordingPermissionsAsync } from 'expo-audio';
import { prepareOffline, transcribeOffline } from './offlineMandarin';

type PairedComputer = { key: string; name: string; alias?: string };

const sampleRate = 16000;
const seconds = 8;
const unclear = '没听清电脑名，请按地址点选。';
const unavailable = '本机普通话暂不可用，请按地址点选。';

function normalize(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/[。.!]+$/, '');
}

// Keep the whole utterance anchored. A suffix, correction or second name must
// never silently resolve to the first computer. Return only the paired key.
export function resolvePointingCommand(text: string, devices: PairedComputer[]): string {
  const spoken = /^把这个方向[,、]?设为[,、:]?(.+)$/.exec(normalize(text))?.[1];
  if (!spoken) throw Error(unclear);
  const matches = devices.filter(device => [device.name, device.alias].some(label => {
    const name = normalize(label ?? '');
    return name && (spoken === name || spoken === '电脑' + name);
  }));
  if (matches.length > 1) throw Error('有多台电脑同名，请按地址点选。');
  if (!matches.length) throw Error(unclear);
  return matches[0].key;
}

// Dedicated stream for one explicit calibration command. Never attach the
// dictation driver, its file writer, its recovery queue or a network ASR route.
async function collectCommand(pcm: Uint8Array, signal: AbortSignal, listening: (finish: () => void) => void) {
  const stream = new AudioModule.AudioStream({ sampleRate, channels: 1, encoding: 'int16' });
  let length = 0;
  let interrupted = false;
  let finish!: () => void;
  const finished = new Promise<void>(resolve => { finish = resolve; });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const subscriptions: Array<{ remove(): void }> = [];
  signal.addEventListener('abort', finish, { once: true });
  try {
    subscriptions.push(stream.addListener('audioStreamBuffer', ({ data, sampleRate: rate, channels }) => {
      const bytes = new Uint8Array(data);
      if (rate !== sampleRate || channels !== 1 || bytes.length % 2 || length + bytes.length > pcm.length) {
        interrupted = true;
        finish();
      } else if (!signal.aborted) {
        pcm.set(bytes, length);
        length += bytes.length;
        if (length === pcm.length) finish();
      }
      bytes.fill(0);
    }));
    subscriptions.push(stream.addListener('audioStreamStatus', status => {
      if (!status.isStreaming) { interrupted = true; finish(); }
    }));
    await stream.start();
    if (signal.aborted || !stream.isStreaming) return 0;
    timeout = setTimeout(finish, seconds * 1000);
    listening(finish);
    await finished;
    return interrupted || signal.aborted || !stream.isStreaming ? 0 : length;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', finish);
    for (const subscription of subscriptions) subscription.remove();
    try { stream.stop(); } finally { stream.release(); }
  }
}

export async function listenForPointingCommand(
  devices: PairedComputer[], signal: AbortSignal, listening: (finish: () => void) => void, recognizing: () => void,
): Promise<string> {
  if (signal.aborted) throw Error('已取消校准。');
  const permission = await getRecordingPermissionsAsync().catch(() => null);
  if (!permission?.granted) throw Error('请先在「语音服务」授权麦克风，或按地址点选。');
  if (signal.aborted) throw Error('已取消校准。');
  await prepareOffline().catch(() => { throw Error(unavailable); });
  if (signal.aborted) throw Error('已取消校准。');
  const pcm = new Uint8Array(sampleRate * 2 * seconds);
  try {
    const length = await collectCommand(pcm, signal, listening).catch(() => {
      throw Error('麦克风暂不可用，请按地址点选。');
    });
    if (signal.aborted) throw Error('已取消校准。');
    if (!length) throw Error(unclear);
    recognizing();
    const text = await transcribeOffline(pcm.subarray(0, length), signal).catch(() => { throw Error(unavailable); });
    if (signal.aborted) throw Error('已取消校准。');
    return resolvePointingCommand(text, devices);
  } finally {
    pcm.fill(0);
  }
}
