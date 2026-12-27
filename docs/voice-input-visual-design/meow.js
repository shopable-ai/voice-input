'use strict';
function createMeow(context, voice = recordedCall) {
  const cache = new Map();
  // Decode local 24 kHz mono PCM16 once, including on file:// pages.
  const pcm = new DataView(Uint8Array.from(atob(voice.pcm), c=>c.charCodeAt(0)).buffer);
  const frames = pcm.byteLength / 2;
  const sample = i=>i<0 || i>=frames ? 0 : pcm.getInt16(2*i,true)/32768;
  function at(i) {
    const k = Math.floor(i);
    return sample(k) + (sample(k+1)-sample(k))*(i-k);
  }
  const smooth = x=>(x<=0 ? 0 : x>=1 ? 1 : x*x*(3-2*x));
  const frequency = x=>{
    const i = Math.min(1,x)*(voice.pitch.length-1), j = Math.floor(i);
    return voice.pitch[j]+((voice.pitch[j+1]??voice.pitch[j])-voice.pitch[j])*(i-j);
  };
  // Map the measured pitch contour to cycle centres in the original recording.
  const centres = [0];
  for(let i=0, phase=0; i<frames; i++) {
    const step = frequency(i/frames)/24000;
    phase += step;
    if(phase>=1) { phase--; centres.push(i+1-phase/step); }
  }
  return function render(piece, index) {
    const width=piece.rhythm.length, beat=index%width;
    const midi=piece.bars[Math.floor(index/width)][0][beat];
    const ms=piece.rhythm[beat], key=[midi,ms,beat].join('/');
    if(cache.has(key)) return cache.get(key);
    const hz=440*2**((midi-69)/12), rate=context.sampleRate;
    const length=Math.round(ms*.96*rate/1000);
    const buffer=context.createBuffer(1,length,rate), data=buffer.getChannelData(0);
    const accent=[1,.81,.91,.78][beat];
    let j=0;
    for(let i=0;i<length;) {
      const x=i/length, pos=x*(frames-1);
      while (j+1<centres.length && centres[j+1]<=pos) j++;
      const f=frequency(x);
      // Crossfade adjacent grains under a Hann window. Traverse the full
      // vowel and release even on the shortest beat. Keep the middle at the
      // score pitch and let the onset and tail glide around it.
      const target=hz*(1-(voice.up??.25)*(1-smooth(x/.25))
        +.07*Math.sin(Math.PI*smooth((x-.12)/.22))
        -(voice.down??.24)*smooth((x-.57)/.34)+.03*smooth((x-.86)/.13));
      const period=rate/target;
      const speed=(target/f)**(voice.color??.45);
      const start=Math.max(0,Math.ceil(i-period)), end=Math.min(length,Math.ceil(i+period));
      const a=centres[j], b=centres[j+1]??a+24000/f, mix=(pos-a)/(b-a);
      for(let k=start;k<end;k++) {
        const offset=(k-i)*speed*24000/rate;
        const grain=at(a+offset)*(1-mix)+at(b+offset)*mix;
        data[k]+=grain*(.5+.5*Math.cos(Math.PI*(k-i)/period));
      }
      i+=period;
    }
    let sum=0;
    for(let i=0;i<length;i++) {
      data[i]*=smooth(i/(rate*.005))*smooth((length-1-i)/(rate*.016));
      sum+=data[i]*data[i];
    }
    const gain=accent*(voice.rms??.045)/Math.sqrt(sum/length);
    for(let i=0;i<length;i++) data[i]*=gain;
    cache.set(key,buffer);
    return buffer;
  };
}
