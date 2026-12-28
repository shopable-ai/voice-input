// R9 and R11 measurements, rigid mallet, contact arc, rebound and note from the local motion lab.
  const clamp = t => Math.max(0, Math.min(1, t));
  const ease = t => 1 - Math.pow(1 - clamp(t), 3);
  const blend = (a,b,t) => a + (b-a)*t;
  const contact = 1000 / 15;
  const settle = 330;
  const angle = d => d * Math.PI / 180;
  const place = (el,[x,y,w,h]) => Object.assign(el.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
  function layer(canvas,box) {
    const [x,y,w,h]=box;
    canvas.width=w*2; canvas.height=h*2; place(canvas,box);
    const ctx=canvas.getContext('2d');
    ctx.setTransform(2,0,0,2,-x*2,-y*2);
    ctx.imageSmoothingQuality='high';
    return ctx;
  }
  function mallet(S,G,r,shaft) {
    const path = new Path2D(), a=Math.atan2(G[1]-S[1],G[0]-S[0]);
    const dx=Math.sin(a)*shaft, dy=-Math.cos(a)*shaft;
    path.moveTo(S[0]+dx,S[1]+dy);
    path.lineTo(G[0]+dx,G[1]+dy);
    path.arc(...G,shaft,a-Math.PI/2,a+Math.PI/2);
    path.lineTo(S[0]-dx,S[1]-dy);
    path.closePath();
    path.moveTo(S[0]+r,S[1]);
    path.arc(...S,r,0,2*Math.PI);
    return path;
  }
  function clip(ctx,path,paint) {
    ctx.save();ctx.clip(path);paint();ctx.restore();
  }
  function paintPlate(ctx,plate,sx=0,sy=0) {
    ctx.drawImage(plate,sx,sy,390,844);
  }
  // Move the mallet as one rigid piece. The point at the handle follows an arc.
  function pose(s,t) {
    const [x,y]=s.S;
    let q, force=0;
    if(t<contact) q=.055+.945*clamp(t/contact)**1.62;
    else {
      const dt=t-contact;
      q=dt<93 ? 1-.77*ease(dt/93) : .23*(1-ease((dt-93)/170));
      force=dt<37?Math.sin(dt/37*Math.PI/2):Math.cos((dt-37)*.044)*Math.exp(-(dt-37)/57);
    }
    return {x:blend(x,s.H[0],q)+2.6*Math.sin(q*Math.PI),
      y:blend(y,s.H[1],q)-6*Math.sin(q*Math.PI),
      rad:angle(s.turn*q), q,force};
  }
  function buildWood(canvas,s,plate,key) {
    const ctx=layer(canvas,s.box), body=new Path2D(s.body);
    const stick=mallet(s.S,s.G,s.radius,key==='above'?3.9:3.75);
    const floor=document.createElement('canvas'),base=layer(floor,s.box);
    // Reveal adjacent material only beneath the original shaft and its cast shadow.
    // Feather the perimeter, and keep the right-hand edge of the slab in perspective.
    const u=plate.naturalWidth/390, v=plate.naturalHeight/844;
    const sample=(a,b,w,h,x,y,dw,dh)=>base.drawImage(plate,a*u,b*v,w*u,h*v,x,y,dw,dh);
    const mask=document.createElement('canvas'),m=layer(mask,s.box);
    m.fillStyle=m.strokeStyle='#23180b';m.lineCap='round';m.lineJoin='round';m.lineWidth=2.4;
    m.shadowColor='#100900';m.shadowBlur=7;m.shadowOffsetX=1;m.shadowOffsetY=1;
    m.fill(stick);m.stroke(stick);
    if(key==='above'){
      sample(306,437,50,135,251,437,50,135);
    } else {
      sample(311,670,78,57,231,670,78,57);
      // The original shadow is soft. Remove it with a tapered matte, not a solid ellipse.
      m.save();m.translate(274,710);m.scale(37,13);m.shadowColor='transparent';
      const soft=m.createRadialGradient(0,0,.08,0,0,1);
      soft.addColorStop(0,'#000');soft.addColorStop(.47,'#000d');soft.addColorStop(1,'#0000');
      m.fillStyle=soft;m.fillRect(-1,-1,2,2);m.restore();
      const shade=base.createRadialGradient(237,695,6,237,695,52);
      shade.addColorStop(0,'#64361b88');shade.addColorStop(1,'#61300f00');
      base.fillStyle=shade;base.fillRect(231,670,80,56);
      base.save();base.translate(250,716);base.scale(32,8);
      const contact=base.createRadialGradient(0,0,0,0,0,1);
      contact.addColorStop(0,'#48200d14');contact.addColorStop(1,'#51250800');
      base.fillStyle=contact;base.fillRect(-1,-1,2,2);base.restore();
    }
    base.globalCompositeOperation='destination-in';base.drawImage(mask,...s.box);
    base.globalCompositeOperation='destination-out';base.fillStyle='#000';base.fill(body);
    const reset=()=>{ctx.clearRect(...s.box);canvas.hidden=true};
    reset();
    function paint(t) {
      canvas.hidden=false;
      const p=pose(s,t), [cx,cy]=s.C;
      ctx.clearRect(...s.box);
      ctx.drawImage(floor,...s.box);
      // A small contact shadow under the lifted head, short and sharp on impact.
      ctx.save();ctx.translate(p.x+2,p.y+(1-p.q)*5+3);
      ctx.scale(1,.56);
      const r=s.radius*1.65,shadow=ctx.createRadialGradient(0,0,0,0,0,r);
      shadow.addColorStop(0,'rgba(37,13,2,.35)');shadow.addColorStop(1,'rgba(37,13,2,0)');
      ctx.fillStyle=shadow;ctx.fillRect(-r,-r,r*2,r*2);ctx.restore();
      if(p.force!==0){
        // Only the carved object responds. Its base stays planted.
        ctx.save();ctx.translate(cx-.7*p.force,cy+1.1*p.force);
        ctx.scale(1+.009*p.force,1-.017*p.force);ctx.translate(-cx,-cy);
        clip(ctx,body,()=>paintPlate(ctx,plate));
        ctx.restore();
      }
      ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.rad);ctx.translate(-s.S[0],-s.S[1]);
      ctx.shadowColor='rgba(30,10,1,.45)';ctx.shadowBlur=3;ctx.shadowOffsetY=3;
      ctx.fillStyle='#542609';ctx.fill(stick);ctx.shadowColor='transparent';
      clip(ctx,stick,()=>paintPlate(ctx,plate));ctx.restore();
      const life=clamp((t-contact)/145);
      if(t>=contact&&life<1){
        ctx.save();ctx.translate(...s.P);ctx.rotate(-.23);
        ctx.globalAlpha=(1-life)*.91;ctx.strokeStyle='#ffe4a5';ctx.lineWidth=1.5*(1-life)+.35;
        ctx.beginPath();ctx.arc(0,0,4+17*ease(life),Math.PI*.64,Math.PI*1.41);ctx.stroke();
        ctx.restore();
      }
      return p;
    }
    return {paint,reset};
  }

  function emitNote(host,s,id) {
    // One original abstract note, with a single brush-like flag and two highlights.
    while(host.children.length>=3) host.firstElementChild.remove();
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 36 38'); svg.setAttribute('aria-hidden','true');
    svg.innerHTML='<g stroke="var(--shine)" stroke-width="2.1" paint-order="stroke" fill="currentColor"><path d="M20 3C22 9 33 8 29 19Q27 13 21 13L21 26C21 32 10 35 9 30C7 25 15 22 19 23Z"/><path d="M8 7Q8 12 12 13Q8 13 7 18Q7 14 3 13Q7 12 8 7Z"/></g>';
    place(svg,[s.P[0]-18,s.P[1]-19,36,38]);host.append(svg);
    const [dx,dy]=s.track,shift=((id*.754877666)%1-.5)*16;
    const keys=[];
    for(let i=0;i<=16;i++){
      const f=i/16,u=1-(1-f)**1.65;
      const x=(dx+shift)*u+13*Math.sin(u*Math.PI*1.26),y=dy*u;
      keys.push({offset:f,opacity:Math.min(1,8*f,(1-f)*2.3),transform:'translate('+x+'px,'+y+'px) rotate('+(-21+37*u)+'deg) scale('+(f<.2?.45+f*2.75:1-.25*(f-.2))+')'});
    }
    const ani=svg.animate(keys,{duration:800,easing:'linear'});
    ani.onfinish=ani.oncancel=()=>svg.remove();
  }
