// Run in ego-browser nodejs with a task space ID supplied before this script.
const page = (await taskSpace(spaceId)).page('p1');
if (new URL(await page.url()).origin !== 'http://127.0.0.1:18548') {
  throw new Error('Open the isolated Mac 4G Expo Web page in p1 first.');
}

await page.evaluate(() => {
  const endpoint = 'ws://127.0.0.1:18767/';
  if (window.voiceMac4gQa) return;

  const stats = window.voiceMac4gQa = {pcmBytes: 0, partial: 0, final: 0};
  const WebSocketClass = window.WebSocket;

  class FixtureSocket extends EventTarget {
    readyState = WebSocketClass.CONNECTING;

    constructor() {
      super();
      setTimeout(() => {
        if (this.readyState !== WebSocketClass.CONNECTING) return;
        this.readyState = WebSocketClass.OPEN;
        this.onopen?.(new Event('open'));
      }, 12);
    }

    send(value) {
      if (typeof value !== 'string') {
        stats.pcmBytes += value.byteLength;
        return;
      }
      const marker = JSON.parse(value);
      if (marker.is_speaking) {
        this.utteranceId = marker.wav_name;
        setTimeout(() => this.deliver('EGO 模拟识别 ', false), 130);
      } else {
        setTimeout(() => this.deliver('甲 English 🎙️', true), 60);
      }
    }

    deliver(text, isFinal) {
      if (this.readyState !== WebSocketClass.OPEN) return;
      stats[isFinal ? 'final' : 'partial']++;
      this.onmessage?.(new MessageEvent('message', {data: JSON.stringify({
        mode: 'online', wav_name: this.utteranceId, text, is_final: isFinal,
      })}));
    }

    close() {
      this.readyState = WebSocketClass.CLOSED;
    }
  }

  window.WebSocket = new Proxy(WebSocketClass, {
    construct(target, args) {
      return args[0] === endpoint ? new FixtureSocket() : Reflect.construct(target, args);
    },
  });

  navigator.mediaDevices.getUserMedia = async () => {
    const audio = new AudioContext();
    const signal = audio.createOscillator();
    const output = audio.createMediaStreamDestination();
    signal.connect(output);
    signal.start();
    await audio.resume();
    const [track] = output.stream.getAudioTracks();
    const stop = track.stop.bind(track);
    track.stop = () => {
      if (track.readyState === 'ended') return;
      stop();
      signal.stop();
      void audio.close();
    };
    return output.stream;
  };
});
console.log({taskSpaceId: spaceId, controlledAsr: true});
