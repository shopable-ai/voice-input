// The renderer works in the original 390 × 844 design coordinates.
// Plates and the transparent instrument sheet are kept verbatim in the build.
const byId=id=>document.getElementById(id);
const deck={
  stone:{title:'静坐',bowl:[78,705,98],bell:[308,699,92],base:'#100905'},
  light:{title:'流光',bowl:[85,710,99],bell:[303,704,90],base:'#0b1819'},
  front:{title:'窗下',bowl:[69,675,88],bell:[332,665,75],base:'#d3ae84'}
};
const frames={};
async function imageFrom(src){
  const img=new Image();img.src=src;await img.decode();return img;
}
function displaySurface(key,img){
  const surface=document.createElement('canvas');
  Object.assign(surface,{width:780,height:1688,naturalWidth:780,naturalHeight:1688});
  const g=surface.getContext('2d');
  g.scale(2,2);g.drawImage(img,0,0,390,844);
  if(key==='front')return surface;
  // Remove legacy input chrome only on this display surface. Keep the central title.
  function band(x,y,w,h,a,b,sw,sh,fade=4){
    for(let j=0;j<h*2;j++){
      g.globalAlpha=Math.min(1,(h+y>=844)?1:(h-j*.5)/fade,y===0?1:j*.5/fade);
      g.drawImage(img,a*2,(b+j*.5/h*sh)*2,sw*2,1,x,y+j*.5,w,.5);
    }
    g.globalAlpha=1;
  }
  // The old plates carried non-interactive status glyphs. Cover those zones
  // on the rendered UI with edge-matched gradients, leaving source files intact.
  const layer=g.getImageData(0,0,780,1688),d=layer.data;
  function across(x,y,w,h,fx,fy,axis='y'){
    const pos=(u,v)=>4*(v*780+u);
    for(let v=y*2;v<(y+h)*2;v++)for(let u=x*2;u<(x+w)*2;u++){
      const a=axis==='x'?pos(x*2-1,v):pos(u,y*2-1),b=axis==='x'?pos((x+w)*2,v):pos(u,(y+h)*2);
      const ratio=axis==='x'?(u/2-x)/w:(v/2-y)/h;
      const k=Math.min(1,(u/2-x)/fx,(x+w-u/2)/fx,(v/2-y)/fy,(y+h-v/2)/fy);
      for(let n=0;n<3;n++){
        const to=pos(u,v)+n;
        d[to]=d[to]*(1-k)+k*(d[a+n]*(1-ratio)+d[b+n]*ratio);
      }
    }
  }
  across(163,25,64,24,6,5);
  const stone=key==='stone';
  across(163,stone?356:350,62,stone?31:43,4,3,'x');
  // Continue the incident diagonal light in the green room, with a smooth seam.
  for(let v=0;v<168;v++){
    for(let u=0;u<780;u++){
      const strength=Math.min(1,Math.max(0,(151-u/2)/41,(u/2-238)/46),(168-v)/40);
      if(!strength)continue;
      const interiorY=134+Math.floor(v/6);
      const interiorX=!stone&&u<308 ? Math.min(304,u+Math.round((interiorY-v)*.92)) : u;
      for(let n=0;n<3;n++){
        const to=(v*780+u)*4+n;
        d[to]=d[to]*(1-strength)+d[(interiorY*780+interiorX)*4+n]*strength;
      }
    }
  }
  // Restore the original wall gradient across the obsolete control's arcs,
  // staying entirely outside the handle and title silhouettes.
  if(!stone){
    for(let i=230;i<=550;i++)for(let j=740;j<850;j++){
      const off=(j*780+i)*4;
      const q=Math.abs(195-i/2), y=j/2;

      if(y>393&&q<39)continue;
      if(y>407&&q<54)continue;
      if(d[off+1]<46||d[off+1]<d[off]+13)continue;
      const candidates=[];
      for(let delta=-12;delta<=12;delta++)for(let axis=0;axis<2;axis++){
        let idx=off+delta*(axis?3120:4);
        if(d[idx+1]<44&&d[idx+1]>d[idx]&&d[idx+2]>d[idx])candidates.push(idx);
      }
      if(candidates.length)for(let n=0;n<3;n++)d[off+n]=Math.round(candidates.reduce((a,b)=>a+d[b+n],0)/candidates.length);
    }
  }
  g.putImageData(layer,0,0);
  const x=195,y=key==='stone'?375:373;
  g.save();g.translate(x,y);g.strokeStyle=key==='stone'?'#ffe6a4':'#b8ebd9';g.lineWidth=1.1;
  g.beginPath();g.moveTo(-12,3);g.quadraticCurveTo(0,10,12,3);g.stroke();
  g.beginPath();g.arc(0,-1,3,0,2*Math.PI);g.fillStyle=g.strokeStyle;g.fill();g.restore();
  // Bottom legacy waveform is not an input. Extend the shaded floor beneath it.
  band(0,737,390,107,0,655,390,82,19);
  const shade=g.createLinearGradient(0,719,0,844);
  shade.addColorStop(0,'#08070600');shade.addColorStop(1,key==='stone'?'#0a0401dc':'#051112cc');
  g.fillStyle=shade;g.fillRect(0,719,390,125);
  return surface;
}
function prop(key,id,compact){
  if(!compact)return deck[key][id];
  const left=id==='bowl';
  if(key==='front')return left?[60,675,112]:[338,665,100];
  return [left?69:321,711,114];
}
function compose(canvas,key,base,metals,compact=false){
  const c=canvas.getContext('2d');
  c.save();c.setTransform(2,0,0,2,0,0);c.imageSmoothingQuality='high';
  c.drawImage(base,0,0,390,844);
  for(const [i,id] of ['bowl','bell'].entries()){
    const [x,y,w]=prop(key,id,compact),floor=y+w*.444;
    function shadow(dx,dy,rx,ry,alpha){
      c.save();c.translate(x+dx,floor+dy);c.scale(rx,ry);
      const gradient=c.createRadialGradient(0,0,0,0,0,1);
      gradient.addColorStop(0,'rgba(16,6,1,'+alpha+')');gradient.addColorStop(.62,'rgba(16,6,1,'+(alpha*.5)+')');gradient.addColorStop(1,'rgba(12,6,2,0)');
      c.fillStyle=gradient;c.fillRect(-1,-1,2,2);c.restore();
    }
    shadow(w*.11,0,w*.61,w*.115,.77);shadow(0,-1,w*.43,w*.062,.9);
    if(key==='light'){
      c.save();c.translate(x,floor+2);c.scale(1,-.45);c.globalAlpha=.16;
      c.filter='blur(7px)';c.drawImage(metals,887*i,0,887,887,-w/2,-w,w,w);c.restore();
    }
    c.save();c.filter=key==='front'?'saturate(.87) brightness(.88)':key==='light'?'saturate(.68) brightness(.80)':'saturate(.89) brightness(.78)';
    c.drawImage(metals,887*i,0,887,887,x-w/2,y-w/2,w,w);c.restore();
  }
  c.restore();
}
function resonance(id,still){
  const host=byId(id).firstElementChild;
  for(const a of host.getAnimations({subtree:true}))a.cancel();
  host.replaceChildren();
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 100 100');svg.setAttribute('aria-hidden','true');
  Object.assign(svg.style,{position:'absolute',width:'100%',height:'100%',left:'0',top:'0',overflow:'visible'});
  host.appendChild(svg);
  const bell=id==='bell',center=bell?70:29;
  svg.innerHTML='<defs><radialGradient id="glint-'+id+'"><stop stop-color="#fffbe4" stop-opacity=".81"/><stop offset="1" stop-color="#ffd57b" stop-opacity="0"/></radialGradient></defs>'+
    '<ellipse cx="49" cy="'+center+'" rx="44" ry="18" fill="url(#glint-'+id+')"/>';
  if(!still)for(let j=0;j<2;j++){
    const ring=document.createElementNS(ns,'ellipse');
    for(const [k,v] of Object.entries({cx:50,cy:center,rx:bell?25:38,ry:bell?6:8,fill:'none',stroke:'#ffe5a0','stroke-width':1.7}))ring.setAttribute(k,v);
    svg.appendChild(ring);ring.style.transformOrigin='50px '+center+'px';ring.style.opacity=0;
    ring.animate([{opacity:.93,transform:'scale(1)'},{opacity:0,transform:'scale(1.67,2.6)'}],{delay:j*145,duration:790,easing:'ease-out'});
  }
  svg.animate([{opacity:1},{opacity:0}],{duration:still?210:1020}).onfinish=()=>svg.remove();
}

// Low-discrepancy phases avoid a fixed "every third tap" accent. No timers:
// feedback always starts at contact and uses the existing bounded host.
function shouldEmitNote(id,key){
  const bias=key === 'front' ? .25 : key === 'light' ? .48 : .12;
  return id===1||(id*.618033989+bias)%1<.66;
}
function motes(host,[x,y],id,key){
  while(host.childElementCount>7)host.firstElementChild.remove();
  const phase=(id*.414213562 + (key === 'front' ? .63 : key === 'light' ? .35 : 0))%1;
  const n=(shouldEmitNote(id,key)?2:3)+Math.floor(phase*3);
  for(let i=0;i<n;i++){
    const el=document.createElement('i'),d=1.9+((i+id)*7%4)*.62;
    const angle=(phase*100+i*38.1966)%100,dx=angle*.76-18,dy=-25-(angle*7%60);
    el.style.cssText='left:'+x+'px;top:'+(y-4)+'px;width:'+d+'px;height:'+d+'px;';
    host.appendChild(el);
    const a=el.animate([{opacity:.94,transform:'scale(.4)'},{opacity:.95,transform:'translate('+(dx*.55)+'px,'+(dy*.24)+'px) scale(1.08)',offset:.22},{opacity:0,transform:'translate('+dx+'px,'+dy+'px) scale(.48)'}],{duration:590+angle*3.5,easing:'ease-out'});
    a.onfinish=a.oncancel=()=>el.remove();
  }
}
