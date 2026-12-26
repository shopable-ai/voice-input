'use strict';
// The planet, sun and ridges are anchored to the original art. Four separate
// banks of mist move over them at different depths. Integrate the density and
// sunlight once per bank so the preview works without WebGL or a server.
const dawn = new Image();
dawn.src = 'dawn.png';
const sky = document.getElementById('sky').getContext('2d');
function buildMist(seed, height) {
  let state=seed;
  const random = () => ((state = Math.imul(1664525,state)+1013904223 >>> 0) / 4294967296);
  const lattice = Float32Array.from({length:65536}, random);
  function noise(x,y,z) {
    const i=Math.floor(x),j=Math.floor(y),k=Math.floor(z);
    let u=x-i,v=y-j,w=z-k;
    u*=u*(3-2*u); v*=v*(3-2*v); w*=w*(3-2*w);
    const n=i+127*j+937*k;
    const a=lattice[n&65535]*(1-u)+lattice[(n+1)&65535]*u;
    const b=lattice[(n+127)&65535]*(1-u)+lattice[(n+128)&65535]*u;
    const d=lattice[(n+937)&65535]*(1-u)+lattice[(n+938)&65535]*u;
    const e=lattice[(n+1064)&65535]*(1-u)+lattice[(n+1065)&65535]*u;
    return (a*(1-v)+b*v)*(1-w)+(d*(1-v)+e*v)*w;
  }
  const bank=document.createElement('canvas');
  bank.width=1080; bank.height=height*2;
  const ctx=bank.getContext('2d'), data=ctx.createImageData(bank.width,bank.height);
  for(let j=0;j<bank.height;j++) {
    const h=j/bank.height;
    for(let i=0;i<bank.width;i++) {
      const x=i/92,y=h*2.8, edge=1.25-5.4*(h-.56)**2;
      let alpha=0, light=0;
      for(let step=0;step<12 && alpha<.98;step++) {
        const z=step*.106;
        const f=noise(x,y,z)+.52*noise(2*x,2*y,2*z)+.27*noise(4.2*x,4.2*y,4*z)
          +.14*noise(9*x,9*y,9*z)+.08*noise(18*x,18*y,18*z)+.04*noise(37*x,37*y,37*z);
        const density=f+edge*.82-1.91-Math.abs(z-.6)*.14;
        if(density<=0)continue;
        const scatter=Math.max(0,Math.min(1,1.48-1.9*h-.95*density+.4*(.5-noise(x-.14,y-.18,z))));
        const opacity=(1-alpha)*(1-Math.exp(-density*1.6));
        light+=scatter*opacity; alpha+=opacity;
      }
      if(!alpha)continue;
      const offset=4*(j*bank.width+i), key=light/alpha;
      data.data.set([81+177*key,88+116*key,143+39*key,255*alpha],offset);
    }
  }
  ctx.putImageData(data,0,0); return bank;
}
const mistLayers = [
  // seed, base, height, horizontal speed, rise, opacity
  [36,527,48,2.6,1,.43], [19,543,63,5.5,4,.63],
  [12,566,98,9,6,.77], [73,591,118,13,10,.90]
];
const skyReady=dawn.decode().then(()=>mistLayers.map(([seed,,height])=>buildMist(seed,height)));
let banks;
skyReady.then(result=>{banks=result;});
function paintSky(t) {
  const ctx=sky;
  ctx.setTransform(ctx.canvas.width/405,0,0,ctx.canvas.height/720,0,0);
  ctx.globalAlpha=1; ctx.drawImage(dawn,0,0,405,720);
  mistLayers.forEach(([,base,h,speed,lift,opacity],i)=>{
    ctx.save();
    const cycle=.48*t+i*1.7;
    ctx.globalAlpha=opacity*(.93+.07*Math.cos(cycle));
    ctx.translate(-7-t*speed,base-lift*(.44*t/4+.42*Math.sin(cycle)));
    ctx.rotate([-.045,.027,-.035,.056][i]);
    ctx.drawImage(banks[i],0,0,540,h);
    ctx.restore();
  });
  const light=ctx.createRadialGradient(41,545,1,41,545,112);
  light.addColorStop(0,'#ffeebdb5'); light.addColorStop(.34,'#ff9d5c52'); light.addColorStop(1,'#ffac5b00');
  ctx.save();ctx.globalCompositeOperation='screen';ctx.globalAlpha=.56+.26*Math.sin(t*.72);
  ctx.fillStyle=light;ctx.fillRect(0,428,160,232);ctx.restore();
}
