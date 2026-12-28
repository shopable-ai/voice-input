// Standalone wooden fish only. Shares the mobile app’s
// pointer owner, mute tickets and renderer. No separate audio or count.
function bindWoodHold(){
  const periods={single:0,slow:1200,steady:1000};
  const threshold=620;
  const keys=['Enter',' '];
  const current=()=>owner?.control===pad?owner:null;
  const live=()=>key&&!dialog.open&&!play.hidden&&!pad.disabled&&!document.hidden;
  const inside=(x,y)=>document.elementFromPoint(x,y)?.closest('[data-kind]')===pad;
  function syncMode(){
    const mode=Object.hasOwn(periods,prefs.pace)?prefs.pace:'slow';
    prefs.pace=mode;
    for(const el of document.querySelectorAll('[name=pace]'))el.checked=el.value===mode;
    $('hint').textContent=periods[mode]?'轻触敲一下，按住连敲':'轻触屏幕敲木鱼';
    pad.setAttribute('aria-description',periods[mode]?
      '按住约 0.6 秒后连续敲击，每 '+periods[mode]/1000+' 秒一次，松开即停。':'每次按下只敲一下。');
  }
  // The downstroke is final. Release or cancellation revokes only future beats.
  function stop(){
    const p=current();
    if(!p)return;
    owner=null;
    clearTimeout(p.timer);
    if(p.id!=null&&pad.hasPointerCapture(p.id))pad.releasePointerCapture(p.id);
  }
  function stillHeld(p){
    if(current()!==p)return false;
    if(!live()||p.capture&&!pad.hasPointerCapture(p.id)||p.id!=null&&!inside(p.x,p.y)){
      stop();
      return false;
    }
    return true;
  }
  function arm(p,due){
    p.timer=setTimeout(()=>{
      if(!stillHeld(p))return;
      const now=performance.now();
      if(now<due-1){arm(p,due);return}
      if(now-due<100)tap('wood',p.permission,true);
      if(current()===p)arm(p,now-due>=100?now+p.period:due+p.period);
    },Math.max(0,due-performance.now()));
  }
  function start(input){
    const p=owner={...input,control:pad,permission:ticket(),period:periods[prefs.pace]};
    const start=performance.now();
    tap('wood',p.permission);
    if(p.period&&current()===p)arm(p,start+threshold);
  }
  function moved(p,e){
    p.x=e.clientX;p.y=e.clientY;
    return Math.hypot(p.x-p.fromX,p.y-p.fromY)>14||!inside(p.x,p.y);
  }
  pad.onpointerdown=e=>{
    e.stopPropagation();
    if(!e.isTrusted||!e.isPrimary||e.button!==0||owner||!live())return;
    e.preventDefault();
    // A captured mouse can redirect a simultaneous touch click in WebKit.
    // Keep native mouse leave delivery and capture only touch / pen.
    if(e.pointerType!=='mouse'){
      try{pad.setPointerCapture(e.pointerId)}catch{return}
    }
    start({id:e.pointerId,capture:e.pointerType!=='mouse',fromX:e.clientX,fromY:e.clientY,x:e.clientX,y:e.clientY});
  };
  pad.onpointermove=e=>{
    const p=current();
    if(p?.id===e.pointerId&&(!(e.buttons&1)||moved(p,e)))stop();
  };
  pad.onpointerup=e=>{
    e.stopPropagation();
    const p=current();
    if(!e.isTrusted||p?.id!==e.pointerId)return;
    stop();
  };
  pad.onpointercancel=pad.onlostpointercapture=pad.onpointerleave=e=>{
    if(current()?.id===e.pointerId)stop();
  };
  pad.oncontextmenu=pad.ondragstart=e=>e.preventDefault();
  // Native accessibility activation only. Keyboard press/release are
  // consumed below and compatibility clicks never count a second time.
  pad.onclick=e=>{
    e.stopPropagation();
    if(e.isTrusted&&!e.detail&&!e.pointerType&&!owner)tap('wood');
  };
  window.addEventListener('keydown',e=>{
    if(!live()||e.metaKey||e.altKey||e.ctrlKey||!keys.includes(e.key))return;
    if(![pad,document.body,document.documentElement].includes(e.target))return;
    e.preventDefault();
    if(e.isTrusted&&!e.repeat&&!owner)start({key:e.key,target:e.target});
  });
  window.addEventListener('keyup',e=>{
    if(e.isTrusted&&current()?.key===e.key){e.preventDefault();stop()}
  },true);
  document.addEventListener('focusin',e=>{
    const p=current();
    if(p?.key&&e.target!==p.target)stop();
  });
  pad.onblur=()=>{if(current()?.key)stop()};
  syncMode();
  return {stop,syncMode};
}

// Adapted from motion-kit/lab/src/audio.js. Park an unconnected context
// during boot so its constructor cannot block the first mallet approach.
async function parkWoodAudio(){
  if(muted())return;
  try{
    const Live=window.AudioContext||window.webkitAudioContext;
    ac=new Live({latencyHint:'interactive'});
    if(ac.state!=='suspended')await ac.suspend();
  }catch{ac?.close().catch(()=>{});ac=null}
}
