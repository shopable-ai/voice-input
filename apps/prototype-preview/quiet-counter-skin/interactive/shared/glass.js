// Original V3 non-musical glass sound effect only.
function createWaterGlass(context,soft=false) {
 const sr=context.sampleRate, cached=[], duration=1.38;
 // Matched duration, fundamental ranges and RMS. A is an irregular glass resonator;
 // B is a damped fluid/bubble resonance, not a melody or continuous background.
 return (_piece,step)=>{
  const i=((Number(step)||0)%4+4)%4;
  if(cached[i])return cached[i];
  const length=Math.round(sr*duration),buffer=context.createBuffer(1,length,sr),data=buffer.getChannelData(0);
  const f=[485,545,432,610][i];
  let seed=4173+i,low=0,ss=0,peak=0;
  const modes=soft?[[1,.105,.38],[.64,.018,.28],[1.92,.009,.19],[2.89,.004,.10]]:[[1,.098,.38],[1.011,.028,.32],[2.74,.018,.20],[5.02,.005,.075]];
  for(let n=0;n<length;n++){
   const t=n/sr,tail=Math.min(1,(duration-t)/.20);
   seed=(Math.imul(seed,1664525)+1013904223)>>>0;
   const noise=(seed/4294967296)*2-1;
   low+=.09*(noise-low);
   let v=0;
   const drift=soft?(-f*.23*.051*(1-Math.exp(-t/.051))):(.08*Math.sin(2*Math.PI*2.2*t)*Math.exp(-t/.22));
   for(const [ratio,amp,decay] of modes) {
    const phase=2*Math.PI*(ratio*(f*t+drift));
    v+=amp*Math.sin(phase)*Math.exp(-t/decay);
   }
   // A very soft, colored contact sound; no harsh broadband electronic click.
   v+=(noise-low)*(soft?.012:.007)*Math.exp(-t/.017)+low*.012*Math.exp(-t/.085);
   // Slightly diffuse reflection, rather than a repetitive pitched echo.
   for(const [dt,g] of [[.049,.037],[.109,.023],[.182,.012]]) {
    if(n>=dt*sr)v+=g*data[n-Math.round(dt*sr)];
   }
   const env=(1-Math.exp(-t/.011))*tail;
   data[n]=v*env; ss+=data[n]**2; peak=Math.max(peak,Math.abs(data[n]));
  }
  const scale=Math.min(.032/Math.sqrt(ss/length),.16/peak);
  for(let n=0;n<length;n++)data[n]*=scale;
  return cached[i]=buffer;
 };
}
