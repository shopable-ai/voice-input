'use strict';
// The shared QA6 script calls this hook after the deferred skin scripts load.
// All feedback is visual. No sound library, capture service or network is used.
function createInteractionFeedback() {
  return window.breezeFeedback;
}

(() => {
  const video = $('film'), slider = $('seekFilm'), time = $('filmTime');
  const studio = document.querySelector('.studio');
  const key = 'yulian.fan.v1:' + location.pathname + location.search;
  const referenceTime = 49 / 30;
  let saved = {};
  try {
    if (performance.getEntriesByType('navigation')[0]?.type === 'reload') {
      saved = JSON.parse(sessionStorage.getItem(key) || '{}') || {};
    }
  } catch { /* The file scheme may disable session storage. */ }

  // Keep previews independent. The shared controls read from their own page's DOM.
  $('interaction').value = 'off';
  $('effect').value = 'off';
  $('skin').value = 'cloud';
  $('still').checked = saved.still ?? $('still').checked;
  const shortDraft = !params.has('sample') && !params.has('empty');
  if (shortDraft) {
    base.splice(0, base.length, '周六早出发，沿海岸往南走。', '带上相机，去海边野餐。');
    localDraft.splice(0, localDraft.length, ...base.map(text => ({text})));
  }
  phrases.splice(0, phrases.length, '去花店', '带上相机', '去看日落', '周六出发');
  if (Array.isArray(saved.draft) && saved.draft.every(p => typeof p?.text === 'string')) {
    localDraft.splice(0, localDraft.length, ...saved.draft);
  }
  function skinLabels() {
    document.title = '语链 · 风扇换装';
    $('tip').firstChild.data = '按住麦克风，拖动选择排版。';
    if (shortDraft && draftTitle.textContent !== '海边的周末') draftTitle.textContent = '海边的周末';
    if (params.has('sample')) {
      $('sample').textContent = '返回预览';
      $('sample').href = 'preview.html';
    }
  }
  // Keep the QA6 draft model and its submit/undo semantics. Only the display,
  // editor and copy adapter for this page use the continuous string.
  function flowValue(flow){
    let value='',offset=0;
    if(flow) flow.replaceChildren();
    localDraft.forEach(({text:part,format},i)=>{
      if(i&&!localDraft[i-1].text.endsWith('\n')) value+='\n';
      if(flow&&['bold','quote','h1','h2','h3','h4'].includes(format)){
        if(offset<value.length)flow.append(value.slice(offset));
        const span=document.createElement('span');
        span.className=format;
        span.textContent=part;
        flow.append(span);
        offset=value.length+part.length;
      }
      value+=part;
    });
    if(flow&&offset<value.length)flow.append(value.slice(offset));
    return value;
  }
  const flow=document.createElement('div');
  flow.id='draftFlow';
  // Only this independent preview replaces the default per-entry paragraphs.
  showDraft=function(){
    const value=flowValue(flow);
    text.replaceChildren(draftTitle,flow);
    $('draft').classList.toggle('empty',!value);
    $('summary').hidden=!value;
    $('tail').textContent=value;
    scrollIntent=false;
    hideThumb();
    text.scrollTop=localDraft.length>base.length?text.scrollHeight:0;
    text.onscroll();
  };
  const edit=$('editItem').onclick;
  $('editItem').onclick=()=>{edit();$('draftSource').value=flowValue()};
  $('saveEdit').onclick=()=>{
    const value=$('draftSource').value;
    if(value!==flowValue()){
      localDraft.splice(0,localDraft.length,...(value?[{text:value}]:[]));
      showDraft();
    }
    $('draftEdit').close();
    $('more').focus();
  };
  $('copyItem').onclick=async()=>{
    try{await navigator.clipboard.writeText(flowValue());setMore(false,true)}
    catch{$('copyItem').textContent='无法复制，请手动复制'}
  };
  showDraft();
  applyView();
  skinLabels();
  const sampleTitle = new MutationObserver(skinLabels);
  sampleTitle.observe(draftTitle, {childList:true});
  $('still').addEventListener('change', skinLabels);
  $('tap').setAttribute('aria-keyshortcuts','Enter');
  $('hold').setAttribute('aria-keyshortcuts','Space');
  // The tap-to-stop action inserts canned text. Keep full text available in reading mode.
  // The shared phrase index subtracts the seed length. Editing or restoring a
  // shorter draft must not leave it negative on the next recording.
  function syncDraft(){
    if (localDraft.length<base.length) base.length=localDraft.length;
    save();
  }
  const afterDraft = new MutationObserver(syncDraft);
  let paused = saved.paused ?? $('still').checked;
  let pendingSeek = saved.at ?? (paused ? referenceTime : null);
  function save(){
    try {
      sessionStorage.setItem(key, JSON.stringify({
        draft:localDraft, still:$('still').checked, paused,
        at:Number.isFinite(video.currentTime) ? video.currentTime : 0
      }));
    } catch { /* Static previews also work without storage. */ }
  }
  if (localDraft.length<base.length) base.length=localDraft.length;
  afterDraft.observe(text, {childList:true});
  // Only the original, silent local source is used.
  video.muted = video.defaultMuted = true;
  video.volume = 0;
  video.addEventListener('volumechange', () => {
    if (!video.muted) video.muted = true;
    if (video.volume) video.volume = 0;
  });
  function updateTime(){
    const t = video.currentTime, d = video.duration;
    if (!Number.isFinite(d)) return;
    slider.max = d;
    slider.value = t;
    time.value = t.toFixed(2) + ' / ' + d.toFixed(2) + ' 秒';
    slider.setAttribute('aria-valuetext',t.toFixed(2)+' 秒');
  }
  function controls(){
    document.querySelectorAll('.filmSwitch').forEach(btn => {
      btn.textContent = paused ? '播放原片' : '暂停原片';
      btn.setAttribute('aria-pressed', String(paused));
    });
  }
  const suspended = () => document.hidden || phone.dataset.layout === 'text' || !!launcher;
  // A single outstanding seek keeps slow decoders from accumulating work.
  // The user's pause preference is independent of this temporary playback mode.
  const reversing = () => !paused && !suspended() && capture?.format==='cancel';
  let stepTimer=0, lastStep=0;
  function reverseStep(){
    stepTimer=0;
    if (!reversing()) return;
    const now=performance.now(), d=video.duration;
    if (!video.seeking && video.readyState>=1 && Number.isFinite(d) && d>0) {
      const delta=lastStep ? Math.min(.14,(now-lastStep)/1000) : 1/15;
      video.currentTime=(video.currentTime-delta+d)%d;
      lastStep=now;
    }
    stepTimer=setTimeout(reverseStep, video.seeking && lastStep!==now ? 16 : 1000/15);
  }
  function stopStepping(){
    clearTimeout(stepTimer);
    stepTimer=lastStep=0;
  }
  function playback(){
    controls();
    if (reversing()) {
      video.pause();
      if (!stepTimer) reverseStep();
      return;
    }
    stopStepping();
    if (paused || suspended()) video.pause();
    else if (video.paused && !video.error) video.play().catch(err => {
      if (err.name === 'AbortError' || suspended() || reversing()) return;
      paused = true; controls();
      if (err.name !== 'NotAllowedError') $('filmError').hidden = false;
    });
  }
  function seek(t){
    paused = true;
    playback();
    if (video.readyState) video.currentTime = Math.min(t,video.duration-.001);
    else pendingSeek = t;
    updateTime(); save();
  }
  function loaded(){
    $('filmError').hidden = true;
    if (pendingSeek !== null) {
      video.currentTime = Math.max(0,Math.min(video.duration-.001,pendingSeek)); pendingSeek = null;
    }
    updateTime(); playback();
  }
  function videoError(){ stopStepping(); $('filmError').hidden = false; paused = true; controls(); }
  video.addEventListener('loadedmetadata',loaded);
  video.addEventListener('error',videoError);
  video.addEventListener('timeupdate',updateTime);
  video.addEventListener('seeked',updateTime);
  video.addEventListener('play',()=>{if(paused||suspended()||reversing())video.pause()});
  if (video.error) videoError();
  else if (video.readyState) loaded();
  else playback();
  for(const btn of document.querySelectorAll('.filmSwitch')) btn.onclick=()=>{
    paused=!paused;
    if (!paused && video.error) video.load();
    playback(); save();
  };
  for(const btn of document.querySelectorAll('.filmStill')) btn.onclick=()=>seek(referenceTime);
  slider.oninput=()=>seek(Number(slider.value));
  $('still').addEventListener('change',()=>{
    if ($('still').checked) seek(referenceTime);
    else { paused=false; playback(); save(); }
  });
  document.addEventListener('visibilitychange',playback);
  window.addEventListener('pagehide',()=>{stopStepping();save();video.pause()});
  window.addEventListener('pageshow',playback);
  const watchPlayback = new MutationObserver(()=>{playback();skinLabels()});
  watchPlayback.observe(phone,{attributes:true,attributeFilter:['data-layout']});
  watchPlayback.observe($('overlay'),{attributes:true,attributeFilter:['hidden']});

  // Size only the decorative backdrop. Never move or replace the live text node.
  const caption=$('caption');
  for(const box of [caption,$('summary')]){
    function fitGlass(){
      if (!box.textContent || !box.getClientRects().length) return;
      const range=document.createRange(),node=box.firstElementChild||box;
      range.selectNodeContents(node);
      const rows=[...range.getClientRects()].filter(r=>r.width>0).slice(-2);
      if(!rows.length)return;
      const last=rows.at(-1),lh=parseFloat(getComputedStyle(box).lineHeight);
      const one=rows.length===1||last.top-rows[0].top>lh*1.5;
      const empty=box===$('summary')?Math.max(0,Math.round((node.getBoundingClientRect().bottom-last.bottom)/lh)):0;
      if(box===$('summary'))node.style.translate=empty?'0 '+empty+'lh':'none';
      box.classList.toggle('singleLine',one&&(rows.length>1||!!empty));
      box.style.setProperty('--words',Math.ceil(Math.max(...(one?[last]:rows).map(r=>r.width)))+'px');
    }
    new MutationObserver(fitGlass).observe(box,{childList:true,characterData:true,subtree:true});
    new ResizeObserver(fitGlass).observe(box);
  }
  // QA6 decides the gesture and its result. The skin only reads that state.
  const stage=$('stage');
  // Keep QA6's classifier and keyboard distances. For direct pointing, ensure
  // each near/far boundary lies between its two visible label centres.
  const hold=$('hold');
  const home=$('home');
  function measureTray(event,surface){
    if(capture?.pointer!==event.pointerId)return;
    capture.surface=surface;
    const center=el=>{
      const b=el.getBoundingClientRect();
      return {x:b.x+b.width/2,y:b.y+b.height/2};
    };
    const origin=center(stage);
    const distance=key=>{
      const p=center($('compass').querySelector('[data-key="'+key+'"]'));
      return Math.hypot(p.x-origin.x,p.y-origin.y);
    };
    const gate=(a,b)=>(distance(a)+distance(b))/2;
    capture.down=gate('nl','nn');
    capture.tray={...origin,side:gate('h3','h4'),dragging:false};
  }
  const press=hold.onpointerdown,activate=hold.onclick;
  let adjustedTouch=false;
  hold.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    // Chrome can promote a nearby touch to a button press. The real hit
    // decides whether this is a tray drag, a full-screen drag or neither.
    adjustedTouch=e.pointerType==='touch'&&!hold.contains(document.elementFromPoint(e.clientX,e.clientY));
    if(adjustedTouch){e.preventDefault();return}
    press(e);
    measureTray(e,false);
  };
  hold.onclick=e=>{
    if(adjustedTouch&&e.detail){adjustedTouch=false;return}
    activate(e);
  };
  // V14.1. QA6 owns capture, submission and cancellation, also outside the tray.
  home.addEventListener('pointerdown',e=>{
    if(phone.dataset.layout!=='full'||capture||drag||launcher||home.inert||
       !e.isPrimary||e.button!==0||!picker.hidden||!$('morePanel').hidden||
       $('draftEdit').open||e.clientY<home.querySelector('header').getBoundingClientRect().bottom)return;
    if(e.target!==home&&!(e.pointerType==='touch'&&hold.contains(e.target)&&adjustedTouch&&
       document.elementFromPoint(e.clientX,e.clientY)===home))return;
    e.preventDefault();
    press(e);
    measureTray(e,true);
  });
  home.addEventListener('contextmenu',e=>{if(capture?.surface)e.preventDefault()});
  function aim(e){
    const c=capture,t=c?.tray;
    if(!t||c.pointer!==e.pointerId)return e;
    if(!t.dragging&&Math.hypot(e.clientX-c.x,e.clientY-c.y)<16)return e;
    t.dragging=true;
    // Project a surface drag onto the same fixed tray. Keep direct tray hits absolute.
    const origin=c.surface?c:t;
    const x=e.clientX-origin.x,y=e.clientY-origin.y,r=Math.hypot(x,y);
    // Map the adjusted side gate back to QA6's 75/67 pair. Angles, the
    // 28/23 centre, downward gate and all original pointer samples stay intact.
    let scale=1;
    if(Math.abs(x)>Math.abs(y)&&r>28&&t.side!==75){
      const adjusted=r>=t.side-8?r-t.side+75:28+(r-28)*39/(t.side-36);
      scale=adjusted/r;
    }
    return {pointerId:e.pointerId,clientX:c.x+x*scale,clientY:c.y+y*scale};
  }
  for(const handler of ['onpointermove','onpointerup']){
    const original=hold[handler];
    hold[handler]=event=>original(aim(event));
  }

  const motionPreference=matchMedia('(prefers-reduced-motion:reduce)');
  const motionOK=()=>!$('still').checked&&!motionPreference.matches;
  function heartIcon(){
    const svg=document.createElementNS(svgNS,'svg'),path=document.createElementNS(svgNS,'path');
    svg.setAttribute('viewBox','0 0 18 17');
    svg.setAttribute('aria-hidden','true');
    path.setAttribute('d','M9 15.7C7.6 14.6 1 10.3 1 5.7 1 1 6.6 -.6 9 3.9 11.7 -.6 17 1.1 17 5.7 17 10.2 10.4 14.6 9 15.7Z');
    svg.append(path);
    return svg;
  }
  // Space hearts by distance along the recorded drag, independent of pointer speed.
  // Each heart stays at its sample. Only its size and opacity animate.
  const trail=new Set(), spacing=15, maxHearts=7;
  let previous=null, distanceToNext=32, nextStart=0;
  function clearTrail(){
    for(const heart of trail) heart.remove();
    trail.clear();
    previous=null;
    distanceToNext=32;
    nextStart=0;
  }
  function stampHeart(x,y,now){
    // Stagger even multiple samples from a single fast pointer event.
    if (nextStart>now+200) return;
    if (trail.size>=maxHearts){
      const oldest=trail.values().next().value;
      oldest.remove();
      trail.delete(oldest);
    }
    const heart=heartIcon();
    heart.classList.add('gestureHeart');
    heart.style.left=x+'px';
    heart.style.top=y+'px';
    nextStart=Math.max(now,nextStart);
    heart.style.animationDelay=(nextStart-now)+'ms';
    nextStart+=36;
    heart.addEventListener('animationend',()=>{
      trail.delete(heart);
      heart.remove();
    },{once:true});
    trail.add(heart);
    stage.append(heart);
  }
  // QA6 handles direction, distance tiers and playback first. This listener
  // does not capture the pointer or change the selected action.
  $('hold').addEventListener('pointermove',e=>{
    if (capture?.pointer!==e.pointerId || !motionOK()) return;
    if (capture.format==='plain'){
      previous={x:e.clientX,y:e.clientY};
      distanceToNext=32-Math.hypot(previous.x-capture.x,previous.y-capture.y);
      return;
    }
    const s=stage.getBoundingClientRect(), r=document.querySelector('.guide.chosen')?.getBoundingClientRect();
    // On the new wider input surface keep heart samples on the actual drag,
    // including beyond the tray box. Leave the caption and bottom actions clear.
    const bounds=capture.surface?home.getBoundingClientRect():s;
    const top=Math.max(bounds.top+8,caption.getBoundingClientRect().bottom+14);
    const bottom=capture.surface?home.querySelector('footer').getBoundingClientRect().top-10:s.bottom-8;
    const now=performance.now();
    const samples=e.getCoalescedEvents?.();
    for(const p of samples?.length?samples:[e]){
      const start=previous||capture;
      const dx=p.clientX-start.x, dy=p.clientY-start.y;
      const length=Math.hypot(dx,dy);
      if (!length) continue;
      for(;distanceToNext<=length;distanceToNext+=spacing){
        const x=start.x+dx*distanceToNext/length, y=start.y+dy*distanceToNext/length;
        if (x<bounds.left+8 || x>bounds.right-8 || y<top || y>bottom ||
            Math.hypot(x-s.left-s.width/2,y-s.top-s.height/2)<s.width*.079 ||
            (r && x>r.left-7 && x<r.right+7 && y>r.top-7 && y<r.bottom+7)) continue;
        stampHeart(x-s.left,y-s.top,now);
      }
      distanceToNext-=length;
      previous={x:p.clientX,y:p.clientY};
    }
  },{passive:true});
  let pending=null,burst=null;
  function clearBurst(){
    pending=null;
    burst?.remove();
    burst=null;
  }
  function resetHearts(){clearTrail();clearBurst()}
  function floatHearts(pos){
    if (!pos || !motionOK()) return;
    const note=document.createElement('span');
    note.className='heartNote';
    note.setAttribute('aria-hidden','true');
    note.style.left=pos.x+'px';
    note.style.top=pos.y+'px';
    note.append(heartIcon(),heartIcon());
    stage.append(note);
    burst=note;
    setTimeout(()=>{note.remove();if(burst===note)burst=null},880);
  }
  function selectHeart(format){
    if (format==='plain'){resetHearts();return}
    clearBurst();
    if (format==='cancel')return;
    const target=document.querySelector('.guide.chosen');
    if (!target)return;
    const r=target.getBoundingClientRect(),s=stage.getBoundingClientRect();
    const dx=r.left+r.width/2-s.left-s.width/2;
    const nearSide=Math.abs(dx)>s.width*.35;
    const side=dx<0?-1:1;
    const x=r.left+r.width/2-s.left+(nearSide?0:side*(r.width/2+12));
    const y=r.top-s.top+(nearSide?-8:r.height*.55);
    pending={x:Math.max(10,Math.min(s.width-14,x)),y};
    floatHearts(pending);
  }
  window.breezeFeedback = {
    start:resetHearts,
    move(format){playback();selectHeart(format)},
    silence(){playback();resetHearts()},
    release(){playback();clearTrail();if (!burst) floatHearts(pending);pending=null}
  };
  motionPreference.addEventListener('change',resetHearts);
  window.addEventListener('resize',resetHearts);
  $('still').addEventListener('change',resetHearts);

  const guideButton=$('again');
  function guideStatus(){
    const on=phone.dataset.hint==='guide' && !capture;
    guideButton.setAttribute('aria-pressed',String(on));
    guideButton.textContent = on ? '收起手势提示' : '显示手势提示';
  }
  guideButton.onclick=()=>{
    if(capture||drag||blocked()||$('voice').hidden)return;
    if(phone.dataset.hint==='guide') hint('');
    else {ready();hint('guide')}
  };
  new MutationObserver(guideStatus).observe(phone,{attributes:true,attributeFilter:['data-hint','class']});
  // Do not cover the idle view with a tutorial. The original replay control is available on phones.
  dismissIntro();guideStatus();
  const shortcuts = new Set();
  const codeMap={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1],
    KeyD:[1,0],KeyA:[-1,0],KeyW:[0,-1],KeyS:[0,1],KeyQ:[-1,-1],KeyE:[1,-1],KeyZ:[-1,1],KeyC:[1,1]};
  const keyboardId=-1;
  let direction=[0,0];
  function keyMove(far){
    if(capture?.pointer!==keyboardId)return;
    const extent=far?129:49;
    move({pointerId:keyboardId,clientX:direction[0]*extent,clientY:direction[1]*extent});
  }
  function clearKeys(){shortcuts.clear();direction=[0,0]}
  function canStart(e){
    const t=e.target;
    return !launcher && !drag && !capture && !$('voice').hidden && !blocked() && !$('draftEdit').open &&
      $('morePanel').hidden && picker.hidden && !e.metaKey&&!e.altKey&&!e.ctrlKey &&
      (t===$('hold') || directPage(t));
  }
  function directPage(t){
    return t===document.body || t===document.documentElement || t===phone || t===$('home');
  }
  document.addEventListener('keydown',e=>{
    if (e.code==='Space' && canStart(e)){
      e.preventDefault();e.stopImmediatePropagation();
      if(e.repeat)return;
      clearKeys(); begin();
      if(!capture)return;
      capture.pointer=keyboardId;capture.x=0;capture.y=0;
      phone.classList.add('held');
      $('tap').disabled=true;
      feedback();tick();
      return;
    }
    if (capture?.pointer===keyboardId){
      if(e.key==='Escape'){clearKeys();return}
      if(e.key==='Enter'){e.preventDefault();return}
      if(e.code==='Space'){e.preventDefault();e.stopImmediatePropagation();return}
      if(e.code in codeMap){
        e.preventDefault();
        shortcuts.add(e.code);
        direction=[0,1].map(axis=>Math.sign([...shortcuts].reduce((acc,c)=>acc+codeMap[c][axis],0)));
        keyMove(e.shiftKey);
      }else if(['Digit0','Numpad0','Home'].includes(e.code)){e.preventDefault();clearKeys();keyMove(false)}
      else if(e.key==='Shift')keyMove(true);
    } else if(e.key==='Enter' && directPage(e.target) && !launcher && !drag && !e.repeat && !$('voice').hidden && $('morePanel').hidden && picker.hidden && !e.metaKey&&!e.altKey&&!e.ctrlKey){
      e.preventDefault();
      if(!capture||capture.pointer===null)$('tap').click();
    }
  },true);
  document.addEventListener('keyup',e=>{
    shortcuts.delete(e.code);
    if(capture?.pointer!==keyboardId)return;
    if(e.key==='Shift' && shortcuts.size)keyMove(false);
    if(e.code==='Space'){e.preventDefault();clearKeys();finish(false)}
  },true);
  window.addEventListener('blur',clearKeys);
  // Give Space back to the tray after operating desktop controls with the mouse.
  studio.addEventListener('click',e=>{if(e.detail&&e.target.closest('button'))e.target.closest('button').blur()});
})();
