const OUTPUT_HZ = 16000;
const CHUNK_FRAMES = 960;

class VoiceInputPcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frames = new ArrayBuffer(CHUNK_FRAMES * 2);
    this.view = new DataView(this.frames);
    this.count = 0;
    this.weight = sampleRate;
    this.sum = 0;
    this.stopped = false;
    this.port.onmessage = ({data}) => {
      if (data !== 'stop' || this.stopped) return;
      this.stopped = true;
      this.flush();
      this.port.postMessage('stopped');
    };
  }

  flush() {
    if (!this.count) return;
    const data = this.count === CHUNK_FRAMES ? this.frames : this.frames.slice(0, this.count * 2);
    this.port.postMessage(data, [data]);
    this.frames = new ArrayBuffer(CHUNK_FRAMES * 2);
    this.view = new DataView(this.frames);
    this.count = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (this.stopped || !channel) return true;
    for (const input of channel) {
      // Box-average the input over each output frame, carrying fractional
      // phase across render quanta for rates such as 44.1 and 48 kHz.
      let remaining = OUTPUT_HZ;
      while (remaining > 0) {
        const weight = Math.min(remaining, this.weight);
        this.sum += input * weight;
        this.weight -= weight;
        remaining -= weight;
        if (this.weight !== 0) continue;
        const sample = Math.max(-1, Math.min(1, this.sum / sampleRate));
        this.view.setInt16(this.count * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
        this.count++;
        if (this.count === CHUNK_FRAMES) this.flush();
        this.weight = sampleRate;
        this.sum = 0;
      }
    }
    return true;
  }
}

registerProcessor('voice-input-pcm', VoiceInputPcm);
