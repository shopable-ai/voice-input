const WINDOW_SAMPLES = 320; // 20 ms of 16 kHz PCM
const MIN_RMS = 64; // About -54 dBFS in signed 16-bit PCM
const HISTORY_WINDOWS = 14;
const ACTIVE_WINDOWS = 10;
const SHORT_CAPTURE_WINDOWS = 16;

// An energy floor for browser recordings. Ignore DC bias and brief spikes.
export class BrowserPcmActivity {
 private history = new Uint8Array(HISTORY_WINDOWS);
 private windows = 0;
 private active = 0;
 private sustained = false;
 private count = 0;
 private sum = 0;
 private squares = 0;

 get isQuiet() {
  // Preserve short, audible interjections when there is little evidence either way.
  return !this.sustained && (this.windows >= SHORT_CAPTURE_WINDOWS || this.active === 0);
 }

 observe(pcm: ArrayBuffer) {
  if (this.sustained) return;
  const view = new DataView(pcm);
  for (let offset = 0; offset < view.byteLength; offset += 2) {
   const sample = view.getInt16(offset, true);
   this.sum += sample;
   this.squares += sample * sample;
   if (++this.count < WINDOW_SAMPLES) continue;
   const variance = this.squares / WINDOW_SAMPLES - (this.sum / WINDOW_SAMPLES) ** 2;
   const audible = Number(variance >= MIN_RMS ** 2);
   const slot = this.windows % HISTORY_WINDOWS;
   this.active += audible - this.history[slot];
   this.history[slot] = audible;
   this.windows++;
   this.count = this.sum = this.squares = 0;
   if (this.active < ACTIVE_WINDOWS) continue;
   this.sustained = true;
   return;
  }
 }
}
