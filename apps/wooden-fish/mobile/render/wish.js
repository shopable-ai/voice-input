// R8 B resting screen with the original unbranded R3 center. All positions are logical points on a 390×844 stage.
// Mallet measurements and isolated wood layer adapted from the local motion-lab.
const clamp=x=>Math.max(0,Math.min(x,1));
const ease=t=>1-(1-clamp(t))**3;
const contact=48,settle=332;
const scenes={
  stone:{
    x:72,bg:'#100905',C:[188,548],S:[339.8,579.1],G:[279.6,623.3],H:[305.5,536.6],
    P:[291.2,540.2],radius:14.75,shaft:7.5,turn:-51,
    body:'M97 505 Q99 491 110 486 Q100 475 115 475 Q137 438 148 431 Q179 414 190 426 Q202 414 235 432 Q249 442 259 469 Q279 468 271 486 Q285 490 281 511 Q320 610 234 615 Q172 626 112 607 Q57 588 97 505Z'
  },
  light:{
    x:924,bg:'#071417',C:[187,519],S:[284.8,598.7],G:[362.3,582.8],H:[307.8,524],
    P:[295.4,524],radius:12.4,shaft:5.1,turn:52,
    body:'M116 459 Q115 445 130 437 L121 441 Q119 433 137 428 Q150 393 186 396 Q218 392 234 429 Q255 432 251 446 L242 441 Q258 451 259 463 C330 535 288 614 191 609 Q91 614 80 540 Q76 492 116 459Z'
  }
};
function drawScene(plate,canvas){
  canvas.getContext('2d').drawImage(plate,0,0);
}
function mallet(S,G,r,shaft){
  const path=new Path2D(),a=Math.atan2(G[1]-S[1],G[0]-S[0]);
  const dx=Math.sin(a)*shaft,dy=-Math.cos(a)*shaft;
  path.moveTo(S[0]+dx,S[1]+dy);path.lineTo(G[0]+dx,G[1]+dy);
  path.arc(...G,shaft,a-Math.PI/2,a+Math.PI/2);
  path.lineTo(S[0]-dx,S[1]-dy);path.closePath();
  path.moveTo(S[0]+r,S[1]);path.arc(...S,r,0,2*Math.PI);
  return path;
}
function clip(ctx,path,draw){ctx.save();ctx.clip(path);draw();ctx.restore()}
function buildWood(canvas,s,plate){
  const box=[64,380,326,274];
  function surface(c){
    c.width=652;c.height=548;
    const g=c.getContext('2d');g.setTransform(2,0,0,2,-128,-760);return g;
  }
  const ctx=surface(canvas),body=new Path2D(s.body);
  const stick=mallet(s.S,s.G,s.radius,s.shaft);
  const floor=document.createElement('canvas'),base=surface(floor);
  const mask=document.createElement('canvas'),m=surface(mask);
  const sample=(a,b,w,h,x,y,dw,dh)=>base.drawImage(plate,a*2,b*2,w*2,h*2,x,y,dw,dh);
  const fill=g=>g.drawImage(plate,0,0,390,844);
  // Local floor behind the shaft and its shadow only, never the seated figure.
  m.fillStyle=m.strokeStyle='#23180b';m.lineCap='round';m.lineJoin='round';m.lineWidth=s===scenes.light?3:7;
  m.shadowColor='#100900';m.shadowBlur=9;m.shadowOffsetX=3;m.shadowOffsetY=s===scenes.light?3:6;
  m.fill(stick);m.stroke(stick);
  if(s===scenes.light){
    sample(299,553,84,20,265,566,116,26);
    clip(base,new Path2D('M261 587.3L360 587.3L390 616H261Z'),()=>{
      // Use the stone exposed below the shaft at its original horizontal scale.
      // Reflect at shared edges to preserve horizontal grain and avoid seams.
      for(const sy of [-1,1])for(const sx of [-1,1]){
        base.save();
        base.translate(333,602);
        if(sy<0)base.transform(1,0,.56,1,0,0);
        base.scale(sx,sy<0?-1.16:1);
        sample(333,602,39,13,0,0,39,13);
        base.translate(78,0);base.scale(-1,1);
        sample(333,602,39,13,0,0,39,13);
        base.restore();
      }
      const depth=base.createLinearGradient(0,587,0,615);
      depth.addColorStop(0,'#081215a8');depth.addColorStop(.38,'#0813153b');
      depth.addColorStop(.67,'#0b0d0e0a');depth.addColorStop(1,'#0a0a0900');
      base.fillStyle=depth;base.fillRect(260,587,130,28);
      const shade=base.createRadialGradient(265,596,5,265,596,53);
      shade.addColorStop(0,'#020809c4');shade.addColorStop(.58,'#04080655');shade.addColorStop(1,'#00000000');
      base.fillStyle=shade;base.fillRect(260,587,130,28);
    });
    // Clear the resting contact shadow with the mallet. A narrow diagonal
    // stroke left a visible streak at the lower edge of the old shadow.
    m.save();m.shadowBlur=6;m.shadowOffsetY=0;
    m.fill(new Path2D('M276 586L325 586L358 582L361 592Q329 601 310 612L280 613Z'));
    m.restore();
  }else{
    sample(361,533,28,112,259,533,128,112);
    const shade=base.createLinearGradient(270,610,350,593);
    shade.addColorStop(0,'#130700a6');shade.addColorStop(.68,'#33170636');shade.addColorStop(1,'#1e0a0110');
    base.fillStyle=shade;base.fillRect(259,533,128,112);
    // Preserve the warm reflection and grain where the tip of the handle rests.
    for(let j=0;j<31;j++){
      const weight=.68*clamp(j/9);
      for(let k=0;k<80;k+=2){
        base.globalAlpha=weight*(1-ease((k-13)/70));
        sample(194+k*.8,620+j*.8,1.6,1,259+k,610+j,2,1);
      }
    }
    base.globalAlpha=1;
  }
  base.globalCompositeOperation='destination-in';base.drawImage(mask,...box);
  base.globalCompositeOperation='destination-out';base.fillStyle='#000';base.fill(body);
  function paint(t,reduced){
    if(reduced)return;
    canvas.hidden=false;ctx.clearRect(...box);
    const dt=t-contact;
    const q=dt<0?.045+.955*clamp(t/contact)**1.5:dt<96?1-.76*ease(dt/96):.24*(1-ease((dt-96)/179));
    const force=dt<0?0:Math.sin(Math.min(dt,34)/34*Math.PI/2)*Math.cos(Math.max(dt-34,0)*.044)*Math.exp(-Math.max(dt-34,0)/53);
    const x=s.S[0]+(s.H[0]-s.S[0])*q+2.6*Math.sin(q*Math.PI),
          y=s.S[1]+(s.H[1]-s.S[1])*q-10*Math.sin(q*Math.PI);
    ctx.drawImage(floor,...box);
    ctx.save();ctx.translate(x+2,y+(1-q)*5+3);ctx.scale(1,.56);
    const r=s.radius*1.65,shadow=ctx.createRadialGradient(0,0,0,0,0,r);
    shadow.addColorStop(0,'#200e0152');shadow.addColorStop(1,'#200e0100');
    ctx.fillStyle=shadow;ctx.fillRect(-r,-r,r*2,r*2);ctx.restore();
    if(force){
      const [cx,cy]=s.C;
      ctx.save();ctx.translate(cx-.85*force,cy+1.3*force);
      ctx.scale(1+.011*force,1-.019*force);ctx.translate(-cx,-cy);
      clip(ctx,body,()=>fill(ctx));ctx.restore();
    }
    ctx.save();ctx.translate(x,y);ctx.rotate(s.turn*q*Math.PI/180);ctx.translate(-s.S[0],-s.S[1]);
    ctx.shadowColor='#1f0c0168';ctx.shadowBlur=3;ctx.shadowOffsetY=3;
    ctx.fillStyle='#542609';ctx.fill(stick);ctx.shadowColor='transparent';
    clip(ctx,stick,()=>fill(ctx));ctx.restore();
    if(dt>=0&&dt<158){
      const life=dt/158;
      ctx.save();ctx.translate(...s.P);ctx.rotate(-.23);
      ctx.globalAlpha=(1-life)*.94;ctx.strokeStyle='#ffe4a5';ctx.lineWidth=1.5*(1-life)+.35;
      ctx.beginPath();ctx.arc(0,0,4+17*ease(life),Math.PI*.64,Math.PI*1.41);ctx.stroke();ctx.restore();
    }
  }
  return {paint,reset(){ctx.clearRect(...box);canvas.hidden=true}};
}
function note(host,s,id,reduced){
  while(host.childElementCount>=6){
    const old=host.firstElementChild;old.getAnimations().forEach(a=>a.cancel());old.remove();
  }
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 36 48');svg.classList.add('note');
  svg.innerHTML='<path fill="#ffedbb" d="M20 6C24 13 35 12 30 25Q30 19 22.8 18L22.8 34C22.8 43 5 46 6 37Q7 30 20 31Z"/><path fill="#fff9da" d="M9 8Q9 14 14 15Q9 15 8.5 21Q8 15 3 15Q8 14 9 8Z"/>';
  svg.style.left=(s.P[0]-16)/3.9+'%';svg.style.top=(s.P[1]-49)/8.44+'%';
  host.append(svg);
  const drift=34+110*((id*.754877666)%1);
  const frames=reduced?[{opacity:1},{opacity:0}]:[
    {opacity:.9,transform:'translate(0, 0) rotate(-22deg) scale(.5)'},
    {opacity:1,transform:'translate(46%, -65%) rotate(6deg) scale(1.03)',offset:.18},
    {opacity:.92,transform:'translate('+(drift+26)+'%, -185%) rotate(15deg)',offset:.54},
    {opacity:0,transform:'translate('+drift+'%, -285%) rotate(-9deg) scale(.76)'}
  ];
  const a=svg.animate(frames,{duration:reduced?400:940,easing:'ease-out'});
  a.onfinish=a.oncancel=()=>svg.remove();
}
