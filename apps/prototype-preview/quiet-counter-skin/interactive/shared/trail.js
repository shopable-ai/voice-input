'use strict';
// The voice stage is the only coordinate system. The background is inert.
const tray=(()=>{
  const stage=$('stage'),compass=$('compass');
  const guide=k=>compass.querySelector('[data-key="'+k+'"]');
  const center=r=>[r.x+r.width/2,r.y+r.height/2];
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const marks=document.createElement('div');
  marks.id='flecks';marks.setAttribute('aria-hidden','true');compass.before(marks);
  const svg='http://www.w3.org/2000/svg';
  const leaf='M2 15Q0 5 16 2Q15 15 5 16L12 7Z';
  const star='M9 0Q10 8 18 9Q10 10 9 18Q8 10 0 9Q8 8 9 0';
  let expiry;
  function clear(){
    clearTimeout(expiry);marks.replaceChildren();
  }
  function begin(c) {
    clear();
    const box=stage.getBoundingClientRect();
    const [x,y]=center(box);
    c.dial={x,y,r:box.width/2};
    // Freeze each boundary halfway between the two rendered label centres.
    const distance=k=>{
      const [u,v]=center(guide(k).getBoundingClientRect());
      return Math.hypot(u-x,v-y);
    };
    c.dial.down=(distance('nl')+distance('nn'))/2;
    c.dial.side=(distance('h3')+distance('h4'))/2;
    phone.removeAttribute('data-finished');
  }
  function track(c,e) {
    if(c.pointer===-1)return VoiceGesture.classify(e.clientX,e.clientY,c.format,c.down);
    if(!c.dragging && Math.hypot(e.clientX-c.x,e.clientY-c.y)<16)return 'plain';
    c.dragging=true;
    const {x,y,side,down}=c.dial;
    // Project a displacement from the full-screen surface onto the fixed tray.
    // Direct control drags retain their existing physical label targets.
    const dx=e.clientX-(c.surface?c.x:x),dy=e.clientY-(c.surface?c.y:y);
    return VoiceGesture.classify(dx,dy,c.format,down,side);
  }
  // Emit only on a new choice, never continuously on pointer movement.
  function mark(key){
    clear();
    if(reduced.matches||key==='plain'||key==='cancel'||!capture)return;
    const {x,y,r}=capture.dial,[u,v]=center(guide(key).getBoundingClientRect());
    const radius=Math.hypot(u-x,v-y),dx=(u-x)/radius,dy=(v-y)/radius;
    const unit=Math.min(1,r/140);
    const lead=Math.min(radius*.6,r*.56);
    for(const [side,along,size,delay] of [[-16,-4,17,0],[9,3,14,30],[22,-10,11,62]]){
      const icon=document.createElementNS(svg,'svg'),shape=document.createElementNS(svg,'path');
      icon.setAttribute('viewBox','0 0 18 18');
      shape.setAttribute('d',phone.classList.contains('night')?star:leaf);
      icon.append(shape);
      const d=lead+unit*along,s=unit*side,span=Math.max(6,size*unit)+'px';
      Object.assign(icon.style,{left:r+d*dx-s*dy+'px',top:r+d*dy+s*dx+'px',
        width:span,height:span,animationDelay:delay+'ms'});
      icon.style.setProperty('--dx',unit*(dx*9-side*dy*.32)+'px');
      icon.style.setProperty('--dy',unit*(dy*8+side*dx*.32-11)+'px');
      marks.append(icon);
    }
    expiry=setTimeout(clear,465);
  }
  function release(cancelled) {
    clear();
    phone.dataset.finished=cancelled?'cancel':'ok';
  }
  function preferences(enabled) {
    const on=enabled&&!reduced.matches;
    phone.classList.toggle('still',reduced.matches);
    phone.classList.toggle('motion',on);
    for(const box of [$('motionToggle'),$('motionPref')]){
      box.checked=on;box.disabled=reduced.matches;
    }
    $('motionLabel').textContent=reduced.matches?'系统已减动':'按压动效与自然光';
    if(reduced.matches)clear();
  }
  $('motionToggle').onchange=$('motionPref').onchange=e=>preferences(e.target.checked);
  reduced.addEventListener('change',()=>preferences(false));preferences(false);
  new ResizeObserver(([e])=>{
    $('motionPlane').style.transform='scale('+e.contentRect.width/390+','+e.contentRect.height/844+')';
  }).observe($('effectsBoard'));
  document.addEventListener('visibilitychange',()=>$('effectsBoard').classList.toggle('paused',document.hidden));
  return Object.freeze({begin,track,mark,release});
})();
