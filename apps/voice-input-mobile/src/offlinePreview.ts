import type { FileHandle } from 'expo-file-system';
import { transcribeOffline } from './offlineMandarin';
import { mandarinText } from './offlinePolicy';
import { hasDictationText } from './dictationText';

// Android AudioStreamFileWriter appends PCM16LE before each buffer event.
// WavDriver validates the sealed WAV before handing its PCM to finish().
const HEADER_BYTES = 44;
const BYTES_PER_MS = 16000 * 2 / 1000;
const STEP = 500 * BYTES_PER_MS;
const WINDOW = 3000 * BYTES_PER_MS;
const SHORT_UTTERANCE = 5000 * BYTES_PER_MS;

// Longer recordings use contiguous checkpoints with a low-energy boundary
// between 7 and 11 seconds. Allow one window of slack for an in-flight decode.
const BLOCK = 11000 * BYTES_PER_MS;
const MAX_TAIL = BLOCK + 2 * WINDOW;

function isQuiet(pcm: Uint8Array) {
  // An empty model result can also mean a clipped or rejected word. Only
  // trust it alongside cached text if the samples are below the native gate.
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  for (let i = 0; i < pcm.length; i += 2) {
    if (Math.abs(view.getInt16(i, true)) >= 64) return false;
  }
  return true;
}

// After a verified spoken prefix, a single low peak is not a word. Require
// every 20 ms frame (including any remainder) below the native energy floor.
// Keep the stricter sample gate for speech evidence and silence at startup.
function quietTail(pcm: Uint8Array) {
  if (isQuiet(pcm)) return true;
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const frame = 20 * BYTES_PER_MS;
  for (let start = 0; start < pcm.length; start += frame) {
    const end = Math.min(start + frame, pcm.length);
    let energy = 0;
    for (let i = start; i < end; i += 2) {
      const value = view.getInt16(i, true);
      if (Math.abs(value) >= 128) return false;
      energy += value * value;
    }
    if (energy >= 64 * 64 * ((end - start) / 2)) return false;
  }
  return true;
}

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

type DecodedRange = {audio: Uint8Array; text: string};

export class OfflineFinal {
  private blocks: DecodedRange[] = [];
  private initial?: DecodedRange;
  private covered = 0;
  private observed = 0;
  private disabled = false;

  constructor(private decode = transcribeOffline) {}

  observe(end: number) {
    this.observed = Math.max(this.observed, end - HEADER_BYTES);
  }

  // Only raw, start-aligned hypotheses cover a prefix. Replace the shorter
  // version as the decoder gains context, even if no caption redraw is needed.
  rememberInitial(pcm: Uint8Array, text: string) {
    if (this.disabled || this.blocks.length || (!text && !isQuiet(pcm))) return;
    this.initial?.audio.fill(0);
    this.initial = {audio: pcm.slice(), text};
  }

  async advance(file: Pick<FileHandle, 'offset' | 'readBytesSync'>, end: number, signal: AbortSignal) {
    if (this.disabled || signal.aborted) return;
    this.observe(end);
    if (end - HEADER_BYTES - this.covered < BLOCK + WINDOW) return;
    let bytes: Uint8Array | undefined;
    let audio: Uint8Array | undefined;
    try {
      file.offset = HEADER_BYTES + this.covered;
      bytes = file.readBytesSync(BLOCK);
      if (bytes.length !== BLOCK) return;
      audio = bytes.slice(0, quietBoundary(bytes));
      const text = mandarinText(await this.decode(audio, signal));
      if (signal.aborted || this.disabled || (!text && !isQuiet(audio))) return;
      this.blocks.push({audio, text});
      this.covered += audio.length;
      audio = undefined;
      this.initial?.audio.fill(0);
      this.initial = undefined;
    } catch {
      // Leave coverage unchanged. A later live buffer can retry this range.
    } finally {
      bytes?.fill(0);
      audio?.fill(0);
    }
  }

  async finish(pcm: Uint8Array, signal: AbortSignal, hadLiveCaption: boolean) {
    if (signal.aborted || this.disabled) throw Error('cancelled');
    if (pcm.length % 2 || pcm.length < this.observed) throw Error('offline-incomplete-audio');
    const ranges = this.blocks.length ? this.blocks : this.initial ? [this.initial] : [];
    let offset = 0;
    for (const {audio} of ranges) {
      if (offset + audio.length > pcm.length) throw Error('offline-incomplete-audio');
      for (let i = 0; i < audio.length; i++) {
        if (pcm[offset++] !== audio[i]) throw Error('offline-audio-mismatch');
      }
    }
    // Leading silence can prove continuity, but it does not prove we have
    // already recognized speech. A late first caption cannot authorize a final.
    if (!hadLiveCaption || !ranges.some(({audio, text}) => hasDictationText(text) && !isQuiet(audio))) {
      if (isQuiet(pcm)) return '';
      throw Error('offline-no-live-speech');
    }
    const tail = pcm.subarray(offset);
    if (tail.length > MAX_TAIL) throw Error('offline-incomplete-audio');
    const prefix = ranges.map(range => range.text).join('');
    if (quietTail(tail)) return prefix;
    const audio = tail.slice();
    try {
      const text = mandarinText(await this.decode(audio, signal));
      if (signal.aborted || this.disabled) throw Error('cancelled');
      if (!hasDictationText(text)) throw Error('offline-incomplete-audio');
      return prefix + text;
    } finally { audio.fill(0); }
  }

  clear() {
    this.disabled = true;
    for (const block of this.blocks) block.audio.fill(0);
    this.initial?.audio.fill(0);
    this.initial = undefined;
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

  get hadLiveCaption() { return this.previous !== undefined; }

  // Never queue growing utterances behind a slow decode. The next buffer
  // takes the latest overlapping window, even after a minute of speech.
  pump() {
    if (this.closed || this.signal.aborted) return;
    try {
      const end = this.file.size;
      if (end == null || end % 2 || end < HEADER_BYTES) return;
      this.final?.observe(end);
      // Keep revising a live, start-aligned short phrase across the normal
      // rolling window boundary. A gap or a slow decoder must not cause a
      // backlog of old windows. Only one recognition can be in flight.
      const revising = this.final && this.lastEnd - HEADER_BYTES >= 2 * STEP && this.previous?.start === HEADER_BYTES &&
        end - HEADER_BYTES <= SHORT_UTTERANCE && end - this.lastEnd <= STEP * 2;
      if (this.pending || end - this.lastEnd < (revising ? 200 * BYTES_PER_MS : STEP)) return;
      const start = revising ? HEADER_BYTES : Math.max(HEADER_BYTES, end - WINDOW);
      this.file.offset = start;
      const pcm = this.file.readBytesSync(end - start);
      if (pcm.length !== end - start) { pcm.fill(0); return; }
      this.lastEnd = end;
      this.pending = this.decode(pcm, this.signal).then(result => {
        if (this.signal.aborted) return;
        const text = mandarinText(result);
        // Stop drains an already-running decode for final coverage, but its
        // late hypothesis must never update the caption.
        if (start === HEADER_BYTES) this.final?.rememberInitial(pcm, text);
        if (this.closed || !hasDictationText(text)) return;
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
