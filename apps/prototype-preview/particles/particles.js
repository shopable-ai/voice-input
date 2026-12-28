/* Decorative layer only. No input, media, storage, text, timers or network requests. */
((window)=>{
'use strict';
const {sin,cos,PI,pow,min,max,round}=Math, tau=PI*2;
const clamp=x=>max(0,min(1,x));
const fract=x=>x-Math.floor(x);
function random(seed){
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
}
function brush(kind,color){
  const c=document.createElement('canvas'); c.width=c.height=96;
  const g=c.getContext('2d');g.translate(48,48);
  const fill=(path,paint)=>{g.fillStyle=paint;g.fill(new Path2D(path))};
  function wash(inner,alpha){
    const gr=g.createRadialGradient(0,0,0,0,0,48);
    gr.addColorStop(0,color+alpha);gr.addColorStop(inner,color+'77');
    gr.addColorStop(.64,color+'18');gr.addColorStop(1,color+'00');
    g.fillStyle=gr;g.fillRect(-48,-48,96,96);
  }
  if(kind==='fog'||kind==='smoke')wash(.35,'ff');
  else if(kind==='leaf'||kind==='petal'){
    const paint=g.createLinearGradient(-12,-22,10,18);
    [color,'#ffffb7',color,'#663f18'].forEach((c,i)=>paint.addColorStop([0,.32,.53,1][i],c));
    if(kind==='leaf'){
      fill('M-44 8 Q-22 -24 5 -13 Q29 -4 46 -10 Q21 23 -9 13 Q-24 8 -44 8Z',paint);
      fill('M-47 10 Q-21 -4 8 1 Q26 3 44 -9 Q27 5 9 3 Q-20 0 -47 12Z','#594407bf');
    }else{
      fill('M-44 -12 Q-39 -37 -8 -27 Q16 -43 42 -5 Q22 32 -14 26 Q-34 22 -44 -12Z',color);
      fill('M-39 -16 Q-33 26 38 -5 Q17 21 -9 21 Q-35 16 -39 -16Z','#ffdddc');
    }
  }else if(kind==='foil'||kind==='prism'){
    wash(.17,'d4');
    fill(kind==='prism'?'M0 -36L13 0L0 37L-13 0Z':'M-26 -25L28 -15L16 26L-28 17Z',color);
    fill(kind==='prism'?'M0 -36L13 0L0 37Z':'M-26 -25L28 -15L16 26Z','#fffbe8dd');
  }else if(kind==='glint'){
    wash(.16,'e8');
    fill('M0 -47 Q3 -5 41 0 Q3 4 0 47 Q-4 4 -41 0 Q-4 -5 0 -47Z',color);
    fill('M0 -23Q3 -2 21 0 Q2 2 0 24 Q-2 2 -21 0 Q-2 -2 0 -23Z','#fffef7');
  }else{
    wash(.38,'ff');
    g.fillStyle=kind==='pollen'?color:'#fffff1';g.beginPath();g.arc(0,0,kind==='pollen'?21:14,0,tau);g.fill();
  }
  return c;
}
function mount({host,theme,strength='medium',lite,petal,guard=()=>({}),reduced=false}){
  const presets=window.YulianParticleThemes;
  const canvas=document.createElement('canvas');
  canvas.dataset.yulianParticles='';canvas.setAttribute('aria-hidden','true');
  canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:0;pointer-events:none;user-select:none;contain:strict';
  const g=canvas.getContext('2d',{alpha:true});
  if(!g)throw Error('Canvas unavailable');
  host.append(canvas);
  const mode=matchMedia('(prefers-reduced-motion:reduce)');
  const constrained=!!(navigator.connection?.saveData||navigator.hardwareConcurrency<=4||navigator.deviceMemory<=3);
  const sprites=new Map();
  const flags={theme,strength,lite:!!lite||constrained,paused:false,reduced};
  let particles=[],burst=[],frame=0,last=0,next=0,clock=0,ended=false,dirty=true;
  let masks=[],drawing,clip,stats={frames:0,drawMS:0,starts:0,shown:0,peak:0};
  let art=null;
  Object.assign(stats,{presses:0,changes:0,visibleContact:0,lastKey:null,lastFar:false});
  const active=()=>!ended&&!flags.paused&&!document.hidden&&!!presets[flags.theme]&&
    !mode.matches&&!flags.reduced&&['medium','low'].includes(flags.strength);
  function refresh(){
    const ratio=min(devicePixelRatio||1,flags.lite?1:2);
    const w=max(1,round(host.clientWidth*ratio)),h=max(1,round(host.clientHeight*ratio));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    g.setTransform(w/390,0,0,h/844,0,0);
    const geometry=guard(canvas.getBoundingClientRect());
    masks=geometry.masks||[];drawing=geometry.tray;clip=geometry.clip;dirty=false;
  }
  function seed(){
    particles=[];burst=[];sprites.clear();
    if(!active())return;
    const preset=presets[flags.theme];
    preset.layers.forEach(({kind,count,bounds,size,alpha,seconds,travel,palette},i)=>{
      const rng=random(4117+927*i+flags.theme.charCodeAt(0));
      const take=Math.ceil(count*(flags.strength==='low'?.65:1)*(flags.lite?.62:1));
      for(let k=0;k<take;k++){
        const [x,y,w,h]=bounds[k%bounds.length];
        particles.push({kind,x:x+w*rng(),y:y+h*rng(),size:size[0]+rng()*(size[1]-size[0]),
          phase:fract((k+.4)*.618+rng()*.16),angle:rng()*tau,seconds:seconds*(.85+.3*rng()),
          alpha,travel,color:palette[Math.floor(rng()*palette.length)]});
      }
    });
  }
  function stamp(kind,x,y,w,h,angle,color,a){
    if(a<.008)return;
    const key=kind+color;
    let img=kind==='petal'&&art;
    if(!img){if(!sprites.has(key))sprites.set(key,brush(kind,color));img=sprites.get(key)}
    g.save();g.translate(x,y);if(angle)g.rotate(angle);g.globalAlpha=clamp(a);
    g.drawImage(img,-w*.5,-h*.5,w,h);g.restore();
  }
  function margin(x,y,size){
    let nearest=size;
    for(const [l,b,w,h] of masks)nearest=min(nearest,max(l-x,x-l-w,b-y,y-b-h));
    return clamp((nearest-size*.28)/(size*.56));
  }
  function motif(kind,color,x,y,size,alpha,t,p){
    if(kind==='leaf'||kind==='petal'||kind==='prism'||kind==='foil'||kind==='glint')alpha*=margin(x,y,size);
    if(alpha<.008)return;
    const turn=t*1.76+p;
    if(kind==='fog'){
      for(let j=0;j<4;j++)stamp(kind,x+(j-1.5)*size*.5,y+sin(j*3+turn*.4)*6,size*1.84,size*(.26+.1*sin(j)),.04,color,alpha*.9);
    }else if(kind==='smoke'){
      // A continuous tapered plume made of overlapping soft puffs. No stroke or emitter.
      for(let j=0;j<34;j++){
        const u=j/33,phase=t*1.13+p-u*6;
        const r=size*(.39+u*1.62+.13*cos(phase*2));
        const px=x+(5+u*13)*sin(phase)+3*cos(phase*2),py=y-u*165;
        stamp(kind,px,py,r,r*1.65,.08,color,alpha*pow(sin(PI*u),.7)*.24*margin(px,py,r*.74));
      }
    }else if(kind==='leaf'||kind==='petal'){
      const spin=(kind==='petal'?1.06:.73)*sin(turn*.65)+.33*cos(p);
      stamp(kind,x,y,size,size*(.62+.5*Math.abs(cos(turn))),spin,color,alpha);
    }else if(kind==='foil'||kind==='prism'){
      stamp(kind,x,y,size*(.68+.48*Math.abs(sin(turn))),size*1.23,kind==='foil'?turn*.68:.21*sin(turn),color,alpha);
    }else if(kind==='reflection')stamp(kind,x,y,size,1.6+sin(turn)*.5,0,color,alpha);
    else{
      const k=kind==='glint'?(.93+.4*sin(t*3.2+p)):1;
      if(kind!=='pollen')stamp('fog',x,y,size*2.65,size*2.65,0,color,alpha*(kind==='glint'?.3:.39));
      stamp(kind,x,y,size*k,size*k,kind==='glint'?sin(turn)*.23:0,color,alpha);
    }
  }
  function paint(){
    if(dirty)refresh();
    const t=clock/1000,preset=presets[flags.theme];
    g.clearRect(0,0,390,844);
    g.save();
    if(clip){g.beginPath();g.rect(...clip);g.clip()}
    let shown=0;
    const opacity=flags.strength==='low'?.78:1;
    for(const p of particles){
      const {kind,travel:[dx,dy,sway],angle}=p;
      const u=fract(p.phase+t/p.seconds),v=u-.5;
      const x=p.x+v*dx+sway*sin(angle+tau*u),y=p.y+v*dy+3*sin(angle+u*5);
      const envelope=kind==='smoke'?.83+.14*cos(t+angle):clamp(min(u,1-u)*5);
      let a=p.alpha*opacity*envelope;
      if(['dust','glint','pollen','reflection','prism'].includes(kind))a*=.69+.31*sin(3*t+angle);
      if(drawing)a*=clamp((Math.hypot(x-drawing[0],y-drawing[1])-drawing[2])/20);
      for(const [left,top,w,h] of preset.protect||[])a*=clamp(max(left-x,x-left-w,top-y,y-top-h)/18);
      if(a<.025)continue;
      shown++;motif(kind,p.color,x,y,p.size,a,t,angle);
    }
    stats.visibleContact=0;
    for(let i=burst.length-1;i>=0;i--){
      const p=burst[i],u=(clock-p.at)/p.life;
      if(u>=1){burst.splice(i,1);continue}
      if(u>=0&&window.YulianContact.draw(p,u,g,stamp,margin,opacity))stats.visibleContact++;
    }
    g.restore(); // Remove fractional plate clipping before masking control rectangles.
    // Use independent clears. Overlapping exclusions can never reveal protected text.
    for(const m of masks)g.clearRect(...m);
    for(const m of preset.protect||[])g.clearRect(...m);
    stats.shown=shown;stats.peak=max(stats.peak,particles.length+burst.length);
  }
  function tick(now){
    frame=0;
    if(!active())return;
    if(now>=next-1){
      const ms=performance.now();
      clock+=last?min(120,max(0,now-last)):0; last=now;
      const interval=1000/(flags.lite?15:30);
      next=next&&now-next<interval?next+interval:now+interval;
      paint();stats.frames++;stats.drawMS+=performance.now()-ms;
    }
    frame=requestAnimationFrame(tick);
  }
  function clear(){
    burst=[];if(frame)cancelAnimationFrame(frame);frame=last=next=0;
    g.clearRect(0,0,390,844);stats.shown=stats.visibleContact=0;
  }
  function restart(){
    clear();dirty=true;seed();
    if(active()){paint();frame=requestAnimationFrame(tick)}
  }
  function action({target,key,far}){
    if(!active()||!window.YulianContact)return;
    if(dirty)refresh();
    const preset=presets[flags.theme];
    const group=window.YulianContact.create({
      theme:flags.theme,target,key,far,clip,masks:masks.concat(preset.protect||[]),
      sequence:stats.starts+1,presses:stats.presses+Number(key==='press'),
      low:flags.strength==='low',lite:flags.lite
    });
    // Exactly one bounded group, never a second scheduler or a trail.
    burst=group;
    for(const p of group)p.at=clock+(p.delay||0);
    stats.starts++;stats[key==='press'?'presses':'changes']++;
    stats.lastKey=key;stats.lastFar=far;
    paint();
  }
  function set(options){
    if(ended)return;
    const previous=JSON.stringify(flags);
    for(const key in flags)if(Object.hasOwn(options,key))flags[key]=options[key];
    flags.lite=constrained||!!flags.lite;
    if(previous!==JSON.stringify(flags)){clock=0;restart()}
  }
  function invalidate(){dirty=true;if(active())paint()}
  const resize=new ResizeObserver(invalidate); resize.observe(host);
  mode.addEventListener('change',restart);document.addEventListener('visibilitychange',restart);
  if(petal){
    const img=new Image();img.onload=()=>{
      if(ended)return;
      art=document.createElement('canvas');art.width=art.height=96;
      const ctx=art.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(img,0,0,96,96);
      img.onload=null;
    };img.src=petal;
  }
  restart();
  return Object.freeze({canvas,set,action,invalidate,
    cancel(){burst=[];if(active())paint()},
    stats(){return {...flags,...stats,allocated:particles.length,burst:burst.length,scheduled:!!frame,
      reduced:flags.reduced||mode.matches,canvasBytes:canvas.width*canvas.height*4+(sprites.size+Number(!!art))*96*96*4}},
    destroy(){
      if(ended)return;
      ended=true;clear();resize.disconnect();
      mode.removeEventListener('change',restart);document.removeEventListener('visibilitychange',restart);
      canvas.remove();canvas.width=canvas.height=0;particles=[];sprites.clear();art=null;
    }
  });
}
window.YulianParticles={mount};
})(window);
