'use strict';
// Original miniature scores. Each row pairs a right-hand line with a broken
// left-hand chord in MIDI pitches. A gesture plays one column, at any tempo.
const pianoPieces = [
  {name:'云海晨光', rhythm:[420,260,320], bars:[
    [[66,69,76], [50,57,61]], [[74,71,69], [43,50,59]],
    [[66,64,62], [47,54,59]], [[64,69,73], [45,52,57]],
    [[71,74,78], [43,50,59]], [[76,74,69], [42,49,57]],
    [[71,69,64], [45,52,61]], [[66,64,62], [50,57,50]]
  ]},
  {name:'风铃小径', rhythm:[300,175,275,200], bars:[
    [[71,74,79,78], [43,50,59,62]], [[76,74,71,67], [48,55,60,64]],
    [[69,72,76,74], [45,52,60,64]], [[71,74,81,79], [47,54,59,62]],
    [[78,76,72,69], [50,57,60,54]], [[71,69,74,67], [43,50,59,55]]
  ]},
  {name:'星河夜航', rhythm:[480,340,390], bars:[
    [[71,66,69], [47,54,62]], [[67,62,64], [43,50,59]],
    [[66,69,73], [42,49,57]], [[74,71,66], [47,54,62]],
    [[67,71,76], [40,47,55]], [[74,69,66], [38,45,57]],
    [[64,61,70], [42,49,58]], [[73,66,59], [47,54,47]]
  ]}
];

function createPiano(context) {
  const rate = context.sampleRate;
  const length = Math.round(rate * 1.8);
  const samples = new Map();
  // Cache individual strings, not every two-hand combination. The brighter
  // partials decay first. Two slightly detuned strings leave a soft tail.
  function tone(midi) {
    if (samples.has(midi)) return samples.get(midi);
    const data = new Float32Array(length);
    const hz = 440 * 2 ** ((midi - 69) / 12);
    const decay = 2.7 + hz / 840;
    const partials = [[1,.68,decay], [1.0016,.32,decay+.3], [2.001,.32,decay+2],
      [3.005,.16,decay+4], [4.012,.083,decay+7], [5.026,.054,decay+13], [7.068,.046,decay+34]];
    for (const [ratio,level,damping] of partials) {
      const step = 2 * Math.PI * hz * ratio / rate;
      const fall = Math.exp(-damping / rate);
      let volume = level;
      for (let i=0;i<length;i++,volume*=fall) data[i] += volume * Math.sin(i * step);
    }
    for (let i=0;i<length;i++) {
      data[i] *= Math.min(1, i / (.004 * rate), (length-1-i) / (.24 * rate));
    }
    samples.set(midi,data);
    return data;
  }

  function render(piece, index) {
    const width = piece.rhythm.length, beat = index % width;
    const [line, chord] = piece.bars[Math.floor(index / width)];
    const melody = tone(line[beat]), leftHand = tone(chord[beat]);
    const accent = [1,.81,.91,.78][beat];
    const buffer = context.createBuffer(2,length,rate);
    const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
    const stagger = Math.round(rate * .016);
    const echoL = Math.round(rate * .053), echoR = Math.round(rate * .079);
    for (let i=0;i<length;i++) {
      const lead = melody[i] * .155 * accent;
      const bass = i < stagger ? 0 : leftHand[i-stagger] * (beat ? .053 : .086);
      // Light stereo spread and cross-reflections, fully contained in the note.
      left[i] = lead * .91 + bass + (i >= echoL ? .14 * right[i-echoL] : 0);
      right[i] = lead + bass * .81 + (i >= echoR ? .12 * left[i-echoR] : 0);
    }
    return buffer;
  }
  return render;
}
