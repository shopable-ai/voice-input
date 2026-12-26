const {writeFileSync} = require('node:fs');

// A continuous tone keeps synthetic ASR cases independent of Chromium's intermittent default beep.
function writeMicrophoneTone(path) {
  const sampleRate = 48000, dataBytes = sampleRate * 2;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(dataBytes, 40);
  for (let frame = 0; frame < sampleRate; frame++) {
    wav.writeInt16LE(Math.round(8192 * Math.sin(2 * Math.PI * 523 * frame / sampleRate)), 44 + 2 * frame);
  }
  writeFileSync(path, wav);
}

module.exports = {writeMicrophoneTone};
