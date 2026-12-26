import type { FileHandle } from 'expo-file-system';
import { transcribeOffline } from './offlineMandarin';
import { mandarinText } from './offlinePolicy';

// Android AudioStreamFileWriter appends PCM16LE before each buffer event.
// Final recognition reads and validates the complete, closed WAV separately.
const HEADER_BYTES = 44;
const BYTES_PER_MS = 16000 * 2 / 1000;
const STEP = 500 * BYTES_PER_MS;
const WINDOW = 3000 * BYTES_PER_MS;

// Keep the final pass independent of the overlapping display windows. The
// on-device recognizer can take longer than the final deadline on a minute of
// audio. Pre-decode contiguous, immutable ranges, leaving the last few seconds
// for the sealed WAV. Choose a low-energy boundary between 7 and 11 seconds.
const BLOCK = 11000 * BYTES_PER_MS;
function quietBoundary(bytes: Uint8Array) {
  const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2);
  const frame = 320; // 20 ms
  let best = Infinity, cut = 0;
  for (let start = 7 * 16000; start + 5 * frame <= pcm.length; start += frame) {
    let energy = 0;
    for (let i = start; i < start + 5 * frame; i += 4) energy += pcm[i] * pcm[i];
    if (energy <= best) {
      best = energy;
      cut = 2 * (start + 5 * frame / 2);
    }
  }
  return cut;
}

export class OfflineFinal {
  private blocks: {audio: Uint8Array; text: string}[] = [];
  private covered = 0;
  private disabled = false;

  constructor(private decode = transcribeOffline) {}

  async advance(file: Pick<FileHandle, 'offset' | 'readBytesSync'>, end: number, signal: AbortSignal) {
    if (this.disabled || signal.aborted || end - HEADER_BYTES - this.covered < BLOCK + WINDOW) return;
    let bytes: Uint8Array | undefined;
    try {
      file.offset = HEADER_BYTES + this.covered;
      bytes = file.readBytesSync(BLOCK);
      if (bytes.length !== BLOCK) return;
      const audio = bytes.slice(0, quietBoundary(bytes));
      const text = mandarinText(await this.decode(audio, signal));
      if (signal.aborted || this.disabled || !text) {
        audio.fill(0);
        this.clear();
        return;
      }
      this.blocks.push({audio, text});
      this.covered += audio.length;
    } catch {
      // No holes. A failed optimization falls back to the original full pass.
      this.clear();
    } finally { bytes?.fill(0); }
  }

  async finish(pcm: Uint8Array, signal: AbortSignal) {
    if (signal.aborted) throw Error('cancelled');
    if (!this.blocks.length) return this.decode(pcm, signal);
    if (pcm.length < this.covered + WINDOW) throw Error('offline-incomplete-audio');
    let offset = 0;
    for (const {audio} of this.blocks) {
      for (let i = 0; i < audio.length; i++) {
        if (pcm[offset++] !== audio[i]) throw Error('offline-audio-mismatch');
      }
    }
    const tail = mandarinText(await this.decode(pcm.slice(offset), signal));
    if (signal.aborted || this.disabled) throw Error('cancelled');
    // Never return just a prefix, even when the tail sounded like silence.
    if (!tail) return this.decode(pcm, signal);
    return [...this.blocks.map(block => block.text), tail].join('');
  }

  clear() {
    this.disabled = true;
    for (const block of this.blocks) block.audio.fill(0);
    this.blocks = [];
    this.covered = 0;
  }
}

type PreviewWindow = {start: number; end: number; text: string; caption: string};

// Only adjacent, overlapping audio can establish a join. Compare the raw
// hypotheses, never older context: a repeated phrase must not revive a gap.
function previewCaption(previous: PreviewWindow | undefined, start: number, text: string) {
  if (!previous || start <= previous.start || start >= previous.end) return text;
  // Bound the search even for a malformed, implausibly long 3-second result.
  if (previous.text.length > 256 || text.length > 256) return text;
  const before = [...previous.text.matchAll(/[\p{L}\p{N}]/gu)];
  const after = [...text.matchAll(/[\p{L}\p{N}]/gu)];
  for (let size = Math.min(before.length, after.length); size >= 3; size--) {
    const offset = before.length - size;
    // Trust a single revised syllable only with five other matching ones.
    let allowance = size >= 6 ? 1 : 0;
    const matches = new Set<string>();
    for (let i = 0; i < size; i++) {
      if (before[offset + i][0] === after[i][0]) matches.add(after[i][0]);
      else if (--allowance < 0) break;
    }
    if (allowance < 0 || matches.size < 2) continue;
    // Use the latest wording and punctuation throughout the overlap. Keep
    // enough earlier context for two lines without growing with the recording.
    const cut = previous.caption.length - previous.text.length + before[offset].index;
    let prefix = previous.caption.slice(0, cut);
    if (after[0].index) prefix = prefix.replace(/[\s\p{P}]+$/u, '');
    return Array.from(prefix).slice(-96).join('') + text;
  }
  return text;
}

export class OfflinePreview {
  private lastEnd = HEADER_BYTES;
  private pending: Promise<void> | null = null;
  private closed = false;
  private previous?: PreviewWindow;

  constructor(
    private file: Pick<FileHandle, 'size' | 'offset' | 'readBytesSync'>,
    private signal: AbortSignal,
    private display: (text: string) => void,
    private decode = transcribeOffline,
    private final?: OfflineFinal,
  ) {}

  // Never queue growing utterances behind a slow decode. The next buffer
  // takes the latest overlapping window, even after a minute of speech.
  pump() {
    if (this.closed || this.signal.aborted || this.pending) return;
    try {
      const end = this.file.size;
      if (end == null || end % 2 || end - this.lastEnd < STEP) return;
      this.lastEnd = end;
      const start = Math.max(HEADER_BYTES, end - WINDOW);
      this.file.offset = start;
      const pcm = this.file.readBytesSync(end - start);
      if (pcm.length !== end - start) return;
      this.pending = this.decode(pcm, this.signal).then(result => {
        if (this.closed || this.signal.aborted) return;
        const text = mandarinText(result);
        if (!text) return;
        const previous = this.previous;
        const caption = previewCaption(previous, start, text);
        this.previous = {start, end, text, caption};
        if (caption !== previous?.caption) this.display(caption);
      }).catch(() => {
        // A transient preview error must neither stop capture nor become a final.
      }).then(() => {
        if (!this.closed) return this.final?.advance(this.file, end, this.signal);
      }).finally(() => { pcm.fill(0); this.pending = null; });
    } catch {
      // The next buffer can retry. Never fall back to a different service.
    }
  }

  close() {
    this.closed = true;
    return this.pending;
  }
}
