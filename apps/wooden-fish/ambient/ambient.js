/* Idle environment • 390 × 844 design space. Plain script; no packages, network, audio or input. */
((scope) => {
'use strict';
const {cos, sin, PI, abs, floor, max, min} = Math;
const TAU = 2 * PI;
const clamp = x => min(1, max(0, x));
const frac = x => x - floor(x);
const wave = p => .5 + .5 * sin(p);
const phase = ms => TAU * frac(ms / 8000);
const profiles = {stone:368, light:252, front:455};
const prefers = () => matchMedia('(prefers-reduced-motion: reduce)');
function rng(seed) {
  return () => ((seed = Math.imul(seed,1664525)+1013904223 >>> 0) / 4294967296);
}
function surface(w,h,ratio=1) {
  const canvas = document.createElement('canvas');
  canvas.width=w*ratio; canvas.height=h*ratio;
  const ctx=canvas.getContext('2d');
  ctx.scale(ratio,ratio);
  return ctx;
}
// Pre-baked soft optical kernels. All sizes are half-extents, independent of viewport DPI.
const brushes = new Map();
function kernel(color,hard=false) {
  const id = color + hard;
  if (!brushes.has(id)) {
    const g=surface(96,96);
    const paint=g.createRadialGradient(48,48,0,48,48,48);
    for (const [p,k] of hard ? [[0,'ff'],[.16,'de'],[.32,'76'],[.63,'1e'],[1,'00']]
                            : [[0,'ff'],[.23,'da'],[.52,'74'],[.8,'16'],[1,'00']]) {
      paint.addColorStop(p,color+k);
    }
    g.fillStyle=paint; g.fillRect(0,0,96,96); brushes.set(id,g.canvas);
  }
  return brushes.get(id);
}
function soft(g,x,y,rx,ry,color,alpha,angle=0,hard=false) {
  if (alpha<.001) return;
  g.save(); g.translate(x,y);
  if (angle) g.rotate(angle);
  g.globalAlpha*=clamp(alpha);
  g.drawImage(kernel(color,hard),-rx,-ry,2*rx,2*ry);
  g.restore();
}
function clip(g,path,fn) {
  g.save(); g.clip(path); fn(); g.restore();
}
// No particle repeats before dissolving fully. Integer cycle counts prevent a periodic jump.
function motes(seed,n,x,y,w,h,dx,dy) {
  const rand=rng(seed);
  const specs=Array.from({length:n},(_,i)=>[x+w*rand(),y+h*rand(),rand(),rand(),.56+rand()**2*1.23,rand()*TAU,i%7===2?2:1]);
  return (g,t,lite,bright,boost=1) => {
    for (let k=0;k<(lite?n*.53:n);k++) {
      const [x0,y0,s,r,rad,p,hz]=specs[k],u=frac(t/TAU*hz+s);
      const x=x0+(u-.5)*dx*(.55+r*.63)+4*sin(t+p)+1.7*cos(2*t-p);
      const y=y0+(u-.5)*dy*(.72+r*.61)+3*sin(t-p);
      const a=boost*sin(PI*u)**2 * (.44+.56*wave(2*t+p)) * bright(x,y);
      if (a<.03) continue;
      const size=rad*(1+.76*(boost-1));
      soft(g,x,y,size*3.5,size*3.5,'#ffda88',a*.41,0,true);
      soft(g,x,y,size*1.15,size*1.15,'#fff5d3',a*.98);
    }
  };
}
const templeDust = motes(616,67,32,92,126,215,35,93);
const altarDust = motes(702,31,75,90,203,133,21,-70);
const edgeDust = motes(443,36,86,103,74,129,34,-68);
const ambientDust = motes(846,39,224,105,85,159,31,-89);
const lightDust = motes(313,40,100,97,181,123,42,-97);
const windowDust = motes(154,39,16,85,111,263,42,83);
const terrace=new Path2D('M0 0 H170 Q148 145 169 177 Q131 189 123 222 L110 291 Q61 300 76 354 H0Z');
const robe=new Path2D('M169 179 Q135 185 128 214 L114 266 Q114 281 119 285 L110 297 Q83 296 75 317 Q70 340 82 356 H199 V319 L166 287 Q142 260 169 179Z');
function temple(g,t,lite,enhanced) {
  // Illuminated suspended dust beside the sculpture, with the robe taking only bounced light.
  const wind=sin(t+.06)+.22*sin(2*t-.48), inc=.79+.038*wind;
  const open=enhanced?wave(t-.94):wave(t+.12);
  clip(g,terrace,()=>{
    soft(g,83+wind*6,168,176,70,'#301610',.16*(1-open),inc);
    soft(g,96+7*wind,174,173,53,'#ffc985',.06+(enhanced?.167:.105)*open,inc);
    soft(g,74,181-(enhanced?14:7)*wind,159,19,'#ffda92',.038+(enhanced?.143:.094)*wave(2*t-.7),inc+.065);
    soft(g,90,149-7*wind,126,12,'#fff0be',.027+.057*wave(t+.3),inc-.06);
    soft(g,87,223+9*wind,128,38,'#ffd883',.05+.061*wave(2*t+.6),inc);
    templeDust(g,t,lite,(x,y)=>clamp(1.16-abs(y-x-92+wind*9)/112)*clamp((x-26)/18)*clamp((y-67)/32)*clamp((331-y)/48),enhanced?1.48:1);
  });
  clip(g,robe,()=>{
    soft(g,137,225+(enhanced?26:14)*wind,79,32,'#ffedba',.024+(enhanced?.25:.15)*open,1.88);
    soft(g,125+14*wind,308,76,36,'#ffdfa0',.026+.095*wave(t-.43),.24);
  });
  if(enhanced){
    // A second flight catches the warmer edge of the beam. Leave the head and face untouched.
    edgeDust(g,t,lite,(x,y)=>clamp((162-x)/20)*clamp((y-76)/27)*clamp((253-y)/35),1.54);
    ambientDust(g,t,lite,(x,y)=>clamp((x-226)/22)*clamp((325-x)/38)*clamp((y-90)/39)*clamp((274-y)/46)*.91,1.32);
    soft(g,130+6*sin(t),193+16*sin(t-.7),23,55,'#ffdfa1',.04+.18*open,.51);
    soft(g,228+12*sin(t),240-15*cos(t),19,63,'#ffebbf',.03+.12*wave(t-.75),.11);
    g.save();g.globalCompositeOperation='destination-out';
    g.translate(192,141);g.scale(47,53);
    const mask=g.createRadialGradient(0,0,0,0,0,1);
    mask.addColorStop(0,'#000');mask.addColorStop(.85,'#000');mask.addColorStop(1,'#0000');
    g.fillStyle=mask;g.fillRect(-1,-1,2,2);g.restore();
  }
}
// Paired cubic boundaries measured on the original three-lobed ribbon.
// A moving band of reflected light follows the tangents; the source silhouette never rotates.
const loops = [
  [[186,155,144,121,167,55,200,53],[200,53,240,48,236,141,199,151]],
  [[199,151,166,175,103,184,115,141],[115,141,127,105,170,116,186,155]],
  [[186,155,204,180,236,199,261,164],[261,164,283,134,242,115,199,151]]
];
const inner = [
  [[186,155,161,132,175,91,211,83],[211,83,236,78,239,123,199,151]],
  [[199,151,157,175,127,144,143,125],[143,125,151,115,173,138,186,155]],
  [[186,155,216,171,245,176,247,160],[247,160,243,136,222,129,199,151]]
];
function cubic(q,u) {
  const b=1-u;
  return [0,1].map(i=>b*b*b*q[i]+3*b*b*u*q[i+2]+3*b*u*u*q[i+4]+u*u*u*q[i+6]);
}
function bezierField() {
  return loops.map((a,j)=>Array.from({length:121},(_,k)=>{
    const i=k<60?0:1,u=k/60-i;
    return [cubic(a[i],u),cubic(inner[j][i],u)];
  }));
}
const field=bezierField();
function ribbonMask(plate) {
  if (!plate) return null;
  const m=surface(360,304);
  m.drawImage(plate,210,84,360,304,0,0,360,304);
  const pix=m.getImageData(0,0,360,304);
  for(let i=0;i<pix.data.length;i+=4) {
    pix.data[i+3]=Math.round(255*clamp((pix.data[i]-92)/96));
  }
  m.putImageData(pix,0,0);
  return m.canvas;
}
function radiance(layer,plate,lite,enhanced) {
  const g=layer, s=lite?1:2;
  const work=surface(180,152,s),mask=ribbonMask(plate);
  work.translate(-105,-42);
  return t=>{
    const breath=enhanced?.5-.5*cos(2*t):wave(t-.4);
    if(enhanced){
      soft(g,193.5,129,64,64,'#48280f',.16*(1-breath));
      soft(g,193.5,129,48+47*breath,41+37*breath,'#ffc56e',.205*breath);
    }
    soft(g,190,134,111,110,'#ffd083',.052+.085*breath);
    soft(g,110+7*sin(t),135,152,52,'#fff2bb',.015+.067*wave(t+.5),.84);
    work.clearRect(105,42,180,152);
    const sparks=[];
    for(let j=0;j<3;j++) {
      const path=field[j];
      const pos=frac(t/TAU+[.04,.39,.80][j]);
      const value=wave(t+j*TAU/3);
      const [a,b]=path[60];
      soft(work,a[0],a[1],72,60,'#452914',(enhanced?.28:.19)*(1-value));
      for(let band=0;band<(lite?2:4);band++){
        const d=[.023,.27,.66,.93][band],span=[.14,.23,.21,.11][band];
        const p=frac(pos+band*.034);
        const point=k=>{
          const a=floor(k),b=min(a+1,120),f=k-a;
          return [0,1].map(i=>(path[a][0][i]*(1-d)+path[a][1][i]*d)*(1-f)+(path[b][0][i]*(1-d)+path[b][1][i]*d)*f);
        };
        const mid=point(p*120),opacity=clamp(min(p,1-p)*8);
        if (band<2) {
          soft(work,...mid,32,29,'#ffe4a3',.58*opacity);
          sparks.push([...mid,opacity]);
        }
        work.save();work.lineCap='round';work.lineJoin='round';
        work.strokeStyle=band%2?'#fff4cd':'#fff8e6';
        for(let i=0;i<12;i++) {
          const u=(i-6)/6,v=p+u*span;
          if(v<=0 || v>=1)continue;
          const f=sin(PI*(i+.5)/12)**2;
          work.globalAlpha=opacity*f*(band===0?.92:.68);
          work.lineWidth=(band===0?1.38:.88)*(.3+f);
          const first=max(0,v*120),last=min(120,(v+span/6)*120);
          work.beginPath();work.moveTo(...point(first));
          work.lineTo(...point((first+last)/2));work.lineTo(...point(last));
          work.stroke();
        }
        work.restore();
      }
    }
    if(mask) {
      work.save();work.globalCompositeOperation='destination-in';
      work.drawImage(mask,105,42,180,152);work.restore();
    }
    g.drawImage(work.canvas,105,42,180,152);
    for(let i=0;i<sparks.length;i+=2) {
      const [x,y,opacity]=sparks[i];
      soft(g,x,y,enhanced?23:17,enhanced?23:17,'#ffb95d',(enhanced?.78:.63)*opacity,0,true);
      soft(g,x,y,4,4,'#fff8cf',.93*opacity,0,true);
    }
    soft(g,193.5,129,26+9*breath,26+9*breath,'#ffcd76',.13+.37*breath);
    soft(g,193.5-4*cos(t),129-4*sin(t),8,8,'#fffadd',.42+.3*wave(t));
    if(enhanced){
      const radius=12+33*breath;
      soft(g,193.5,129,radius,radius,'#fff0aa',.48*breath);
      soft(g,193.5,129,6+9*breath,6+9*breath,'#fffdeb',.70*breath);
      lightDust(g,t,lite,(x,y)=>clamp((y-67)/31)*clamp((239-y)/34)*.96,1.52);
    }
    altarDust(g,t,lite,(x,y)=>clamp((y-62)/26)*clamp((240-y)/39)*.81,enhanced?1.54:1);
  };
}

// Each twig casts a panicle of tapering leaves, offset in depth, with lag at its tip.
// Shadows are rendered at low optical resolution then diffused by upsampling, not a CSS blur over the photo.
const twigs = [
  [110,27, 52,29, .95,1.88],[133,76, 61,31,1.03,.3],
  [169,53, 68,28,.82,2.5],[204,88, 55,17,.75,1.26],
  [285,210,-27,31,.8,-.4],[288,114,-48,26,.76,-1.3]
];
function leafSpray(g,wind,t,[x,y,dx,dy,size,p]){
  const sign=Math.sign(dx),sway=wind*size + 1.9*cos(t*2+p);
  const tipX=x+dx+sign*sway*.72, tipY=y+dy+sway*.7;
  const centerX=x+dx*.5+sway*.18,centerY=y+dy*.28;
  g.lineWidth=1.15*size;
  g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(centerX,centerY,tipX,tipY);g.stroke();
  for(let i=0;i<7;i++){
    const u=.15+i*.132;
    const cx=x*(1-u)**2+2*(1-u)*u*centerX+tipX*u*u;
    const cy=y*(1-u)**2+2*(1-u)*u*centerY+tipY*u*u;
    const a=(i%2?1.34:.31)+.29*sin(i*9.1+p)+.12*sin(2*t-i*.11+p)+.025*sway;
    const length=size*(23+12*sin(i*3.71+p)**2);
    const w=size*(4+1.5*sin(i*2.34+p));
    g.save();g.translate(cx,cy);g.scale(sign,1);g.rotate(a);
    g.beginPath();g.moveTo(0,0);
    g.bezierCurveTo(length*.23,-w,length*.72,-w*.7,length,w*1.55);
    g.bezierCurveTo(length*.58,-w*.34,length*.27,1.65*w,0,0);
    g.fill();g.restore();
  }
}
const wall = new Path2D('M0 0H317V78L329 210L360 307L315 372L277 286L244 267L247 207Q247 158 233 156H158Q148 157 148 188L148 272L123 291L96 377H0Z');
const sleeve = new Path2D('M101 380Q104 357 124 309Q133 284 159 282L149 389L109 421L92 417Z');
function windowLight(g,lite){
  // Keep the head fully clear; feather outward into the glowing wall so the mask is invisible.
  const aura=surface(192,216);
  aura.translate(96,108);aura.scale(96,108);
  const feather=aura.createRadialGradient(0,0,0,0,0,1);
  feather.addColorStop(0,'#000');feather.addColorStop(.735,'#000');
  feather.addColorStop(.81,'#000d');feather.addColorStop(.94,'#0002');feather.addColorStop(1,'#0000');
  aura.fillStyle=feather;aura.fillRect(-1,-1,2,2);
  const low=surface(106,104);
  const cast=(t,wind)=>{
    low.clearRect(0,0,106,104);low.save();
    low.scale(.25,.25);low.fillStyle=low.strokeStyle='#4b381e';
    for(const branch of twigs)leafSpray(low,wind,t,branch);
    low.restore();
  };
  return t=>{
    const wind=9*sin(t-.36)+3.4*sin(t*2+.16)+1.4*sin(3*t);
    const cloud=wave(t-.71);
    cast(t,wind);
    clip(g,wall,()=>{
      soft(g,167,91+wind,136,108,'#9c693c',.11*(1-cloud),.52);
      soft(g,186+wind*.33,95+wind*.63,108,151,'#fff6cb',.065+.19*cloud,-.99);
      for(const [i,[x,y,w,h]] of [[129,42,36,17],[171,64,39,14],[215,86,47,16],[135,95,28,17],[228,117,55,19],[146,157,55,23],[282,254,48,20],[145,245,27,18]].entries()) {
        const k=wave(2*t-.3*i);
        soft(g,x+wind*(i%2?.62:.3),y+wind*.44,w,h,'#fff9de',.06+.31*k,.55+.02*sin(t));
      }
      g.save();
      g.imageSmoothingEnabled=true;g.imageSmoothingQuality='low';
      const gain=.046+.049*wave(t-.4);
      for (const [x,y] of [[-1.9,-1],[1.9,1],[0,2.1],[0,-2.1]]) {
        g.globalAlpha=gain*.48;g.drawImage(low.canvas,x+wind*.44,y,424,416);
      }
      g.restore();
      soft(g,50+wind*.58,201,19,179,'#fffde8',.11+.22*wave(t+.32),.016);
      soft(g,73+wind*.3,191,16,201,'#895b2f',.067+.11*wave(t+.21),.018);
      soft(g,21,249,48,169,'#fffaca',.14*wave(t*2+.8));
      windowDust(g,t,lite,(x,y)=>clamp((y-67)/35)*clamp((340-y)/54)*.86);
    });
    g.save();g.globalCompositeOperation='destination-out';g.drawImage(aura.canvas,100,102);g.restore();
    clip(g,sleeve,()=>{
      soft(g,120+.48*wind,352+wind,14,71,'#ffefbb',.1+.27*cloud,.32);
      soft(g,128+wind*.3,358,8,61,'#aa6d3c',.028+.091*wave(t-.07),.29);
      soft(g,113,390+wind*.24,44,14,'#fff9d5',.29*cloud,-.37);
    });
  };
}
// Feathered exclusion for the original title bar, tool buttons and their backdrop blur.
function headerMask(ctx) {
  const mask=surface(390,154);
  const bar=mask.createLinearGradient(0,0,0,68);
  bar.addColorStop(0,'#000');bar.addColorStop(.72,'#000');bar.addColorStop(1,'#0000');
  mask.fillStyle=bar; mask.fillRect(0,0,390,68);
  for(const x of [37,353]){
    const corner=mask.createRadialGradient(x,35,0,x,35,114);
    corner.addColorStop(0,'#000');corner.addColorStop(.68,'#000');corner.addColorStop(1,'#0000');
    mask.fillStyle=corner; mask.fillRect(0,0,390,154);
  }
  return ()=>{
    ctx.save();ctx.globalCompositeOperation='destination-out';
    ctx.drawImage(mask.canvas,0,0);ctx.restore();
  };
}
// The two optional AI themes carry text within the moving area. Cut out their original pixels,
// with a soft penumbra outside the fully transparent graphic clearance.
function plateMask(ctx,rect) {
  if (!rect) return null;
  const [x,y,w,h]=rect, pad=22;
  const g=surface(w+2*pad,h+2*pad);
  // Bake a smooth distance falloff once. An ordinary drop shadow leaves a hard 50% edge.
  const width=g.canvas.width, height=g.canvas.height;
  const pixels=g.createImageData(width,height);
  for (let row=0;row<height;row++) {
    const dy=max(pad-row,0,row-(pad+h-1));
    for (let col=0;col<width;col++) {
      const dx=max(pad-col,0,col-(pad+w-1));
      const a=clamp(1-Math.hypot(dx,dy)/pad);
      pixels.data[(row*width+col)*4+3]=Math.round(255*a*a*(3-2*a));
    }
  }
  g.putImageData(pixels,0,0);
  return ()=>{
    ctx.save();ctx.globalCompositeOperation='destination-out';
    ctx.drawImage(g.canvas,x-pad,y-pad);ctx.restore();
  };
}
function mount({host,plate,theme,lite,preserve,auto=true,ratio,after=plate,motion=prefers(),strength="medium"}) {
  if(!Object.hasOwn(profiles,theme)||!host)throw Error('Unknown ambient scene or missing host');
  const slow=lite??(navigator.connection?.saveData===true||navigator.hardwareConcurrency<=4||navigator.deviceMemory<=3);
  const rate=slow?15:30, scale=slow?1:min(2,ratio||Math.ceil(devicePixelRatio||1));
  const height=profiles[theme], g=surface(390,height,scale), canvas=g.canvas;
  canvas.dataset.ambient=theme;canvas.dataset.tier=slow?'lite':'full';
  canvas.setAttribute('aria-hidden','true');
  Object.assign(canvas.style,{position:'absolute',inset:'0 auto auto 0',width:'100%',height:(height/844*100)+'%',pointerEvents:'none',userSelect:'none'});
  if(after?.parentNode===host)after.after(canvas);else host.append(canvas);
  const reduce=motion,exclude=headerMask(g),protect=plateMask(g,preserve);
  const enhanced=strength!=='low';
  canvas.dataset.strength=enhanced?'medium':'low';
  const render=theme==='light'?radiance(g,plate,slow,enhanced):theme==='front'?windowLight(g,slow):t=>temple(g,t,slow,enhanced);
  let paused=!auto,away=false,ended=false,clock=0,stamp=0,next=0,id=0;
  const blocked=()=>ended||reduce.matches||document.hidden||away;
  function paint(ms) {
    if(ended||reduce.matches)return;
    g.clearRect(0,0,390,height);
    render(phase(ms));exclude();protect?.();
  }
  function loop(now){
    id=0;
    if(reduce.matches){canvas.hidden=true;return}
    if(paused||blocked())return;
    if(!stamp) stamp=now;
    clock+=min(100,max(0,now-stamp));stamp=now;
    if(clock+.55>=next){
      paint(clock);
      next+=1000/rate;
      if(next<=clock)next=clock+1000/rate;
    }
    id=requestAnimationFrame(loop);
  }
  function sync(){
    cancelAnimationFrame(id);id=stamp=0;
    canvas.hidden=reduce.matches;
    if(blocked())return;
    paint(clock);
    if(!paused){ next=clock+1000/rate; id=requestAnimationFrame(loop); }
  }
  function leave(){away=true;sync()}
  function back(){away=false;sync()}
  const hooks=[[document,'visibilitychange',sync],[reduce,'change',sync],[window,'pagehide',leave],[window,'pageshow',back],[window,'resize',sync]];
  for(const [el,key,fn] of hooks)el.addEventListener(key,fn);
  sync();
  return {
    canvas,rate,
    pause(){paused=true;sync()},
    resume(){paused=false;sync()},
    seek(ms){if(!Number.isFinite(ms))throw Error('Expected milliseconds');clock=ms;paused=true;sync()},
    destroy(){ended=true;cancelAnimationFrame(id);for(const [el,key,fn] of hooks)el.removeEventListener(key,fn);canvas.remove()}
  };
}
scope.WoodlandIdle=Object.freeze({mount,period:8000});
})(window);
