const $=byId,play=$('play'),pad=$('hit'),stage=$('stage'),dialog=$('settings');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const storageKey='muyu-mobile-v1',roundKey=storageKey+'-round';
const catalog=new Map(skins.map(s=>[s.id,s]));
let lighting=null;
const tones=['warm','clear','deep','bowl'];
const prefs={scene:'stone',tone:'warm',volume:65,quiet:false,count:true,pace:'slow'};
let key='',total=0,played=false,wood=null,renderer=null,metals=null,serial=0,active=null,frame=0,owner=null;
const queue=[];
// A mute transition revokes permission for all pending inputs. Holding a
// pointer or space bar across an unmute never upgrades the original strike.
let generation=0;
const ticket=()=>muted()?null:generation;
const keysDown=new Map();
try{
  const saved=JSON.parse(localStorage.getItem(storageKey)||localStorage.getItem('muyu-mobile-candidate-v1')||localStorage.getItem('muyu-scenes-v2-r2')||'{}');
  if(catalog.has(saved.scene))prefs.scene=saved.scene;
  if(['single','slow','steady'].includes(saved.pace))prefs.pace=saved.pace;
  if(tones.includes(saved.tone))prefs.tone=saved.tone;
  if(Number.isInteger(saved.volume)&&saved.volume>=0&&saved.volume<=100)prefs.volume=saved.volume;
  for(const k of ['quiet','count'])if(typeof saved[k]==='boolean')prefs[k]=saved[k];
}catch{}
try{
  const round=JSON.parse(sessionStorage.getItem(roundKey)||'{}');
  if(Number.isSafeInteger(round.total)&&round.total>=0)total=round.total;
  played=round.played===true;
}catch{}
const remember=()=>{try{localStorage.setItem(storageKey,JSON.stringify(prefs))}catch{}};
const saveRound=()=>{try{sessionStorage.setItem(roundKey,JSON.stringify({total,played}))}catch{}};
function info(text){
  const region=dialog.open?$('audioNotice'):$('notice');
  region.hidden=false;region.textContent=text;
  clearTimeout(region.timer);region.timer=setTimeout(()=>region.hidden=true,2300);
}
const buffers=new Map();
let ac=null,master=null,last=null;
const muted=()=>prefs.quiet||!prefs.volume;
const gain=()=>muted()?0:prefs.volume/100;
async function decode(){
  const Offline=window.OfflineAudioContext||window.webkitOfflineAudioContext;
  if(!Offline)return;
  const offline=new Offline(1,1,48000);
  await Promise.allSettled(Object.entries(samples).map(async ([k,b64])=>{
    const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
    buffers.set(k,await offline.decodeAudioData(bytes.buffer));
  }));
}
let previewSerial=0;
function unlock(){
  if(muted())return;
  try{
    if(!ac||ac.state==='closed'){
      const Live=window.AudioContext||window.webkitAudioContext;
      ac=new Live({latencyHint:'interactive'});master=null;
    }
    if(!master){
      master=ac.createGain();
      master.gain.value=gain();master.connect(ac.destination);
    }
    if(ac.state!=='running')return ac.resume().catch(()=>{});
  }catch{}
}
function previewState(playing){
  $('try').toggleAttribute('data-playing',playing);
  $('try').lastElementChild.textContent=playing?'停止':'试听';
  $('try').setAttribute('aria-label',playing?'停止试听':'试听所选铜磬');
}
// Only a different instrument can carry a soft tail into the next strike.
// Retiring voices are tracked as well, so mute and page changes silence them all.
const voices=new Set();
let previousTone='',consecutive=0;
function fade(next=null,immediate=false){
  previewSerial++;previewState(false);
  if(!ac)return;
  const now=ac.currentTime;
  for(const voice of voices){
    const {node,amp,tone}=voice;
    const same=tone===next;
    if(voice.retiring&&next&&!same)continue;
    const dt=next&&!same&&!voice.preview?(tone==='wood'?.09:.38):.023;
    if(immediate||ac.state!=='running'||!next&&muted()){
      amp.gain.cancelScheduledValues(now);amp.gain.value=0;node.stop(now);
      node.disconnect();amp.disconnect();voices.delete(voice);
    }else{
      const value=amp.gain.value;
      amp.gain.cancelScheduledValues(now);
      amp.gain.setValueAtTime(value,now);
      amp.gain.linearRampToValueAtTime(0,now+dt);
      node.stop(now+dt+.002);
    }
    voice.retiring=true;
  }
  last=null;
}
function sound(tone,preview=false){
  if(muted()||document.hidden||dialog.open!==preview)return;
  if(!buffers.has(tone)||!master||ac?.state==='closed'||(preview&&ac.state!=='running')){info('声音暂不可用，请再轻触一下');return}
  try{
    fade(preview?null:tone);
    const node=ac.createBufferSource(),amp=ac.createGain();
    node.buffer=buffers.get(tone);node.connect(amp);amp.connect(master);
    consecutive=(!preview&&tone===previousTone)?consecutive+1:0;previousTone=preview?'':tone;
    // Vary impact strength subtly on successive strikes. Original pitch is retained.
    amp.gain.value=preview||!consecutive?1:.918+.082*Math.random();
    const voice={node,amp,preview,tone,retiring:false};
    node.onended=()=>{voices.delete(voice);node.disconnect();amp.disconnect();if(last?.node===node){last=null;previewState(false)}};
    // Start in the input event, including the first gesture that resumes Web Audio.
    // A blocked context cannot accumulate sounds for a future unlock.
    node.start();voices.add(voice);last=voice;
    if(ac.state!=='running'){
      const context=ac;
      setTimeout(()=>{
        if(voices.has(voice)&&context.state!=='running'){
          node.stop();node.disconnect();amp.disconnect();voices.delete(voice);
          if(last===voice){last=null;info('声音暂不可用，请再轻触一下')}
        }
      },140);
    }
    if(preview)previewState(true);
  }catch{info('未能播放声音，请用浏览器打开')}
}
function sync(){
  if(muted()){
    generation++;
    fade();
  }
  if(master){
    const now=ac.currentTime;
    master.gain.cancelScheduledValues(now);
    if(muted()||!voices.size)master.gain.value=gain();
    else master.gain.setTargetAtTime(gain(),now,.006);
  }
  $('quiet').checked=prefs.quiet;
  $('vol').value=prefs.volume;
  $('vol').style.setProperty('--fill',prefs.volume+'%');
  $('vol').setAttribute('aria-valuetext',prefs.volume+'%');
  $('percent').textContent=prefs.volume+'%';
  $('counting').checked=prefs.count;
  $('silent').hidden=!muted();
  $('open').setAttribute('aria-label',muted()?'设置，已静音':'设置');
  $('try').disabled=muted();
  for(const el of document.querySelectorAll('input[type=radio]'))el.checked=el.value===prefs[el.name];
  footer();
}
function cleanup(){
  woodHold.stop();
  keysDown.clear();generation++;cancelAnimationFrame(frame);frame=0;owner=null;active=null;queue.length=0;fade(null,true);
  previousTone="";consecutive=0;renderer?.reset();$('notes').replaceChildren();$('notice').hidden=true;$('audioNotice').hidden=true;
  for(const id of ['bowl','bell'])$(id).firstElementChild.replaceChildren();
}
function layout(){
  if(!key)return;
  const w=play.clientWidth,h=play.clientHeight;
  // Preserve the entire composition. The dark/light surround is also a wood target.
  const landscape=w>h;
  const scale=Math.min(w/390,h/(landscape?700:844)),sw=390*scale,sh=844*scale;
  play.toggleAttribute('data-wide',landscape);
  play.toggleAttribute('data-gutters',w-sw>1);
  stage.style.transform='translate('+(-sw/2)+'px,'+(-sh/2)+'px) scale('+scale+')';

  const compact=scale<.55&&landscape;
  if(play.dataset.compact!==String(compact)){
    play.dataset.compact=String(compact);
    compose($('base'),key,frames[prefs.scene],metals,compact);
    const surround=$('surround'),sg=surround.getContext('2d');
    sg.drawImage(frames[prefs.scene],0,0,22,1688,0,0,64,422);
    sg.drawImage(frames[prefs.scene],758,0,22,1688,64,0,64,422);
  }
  for(const id of ['bowl','bell']){
    let [x,y,size]=prop(key,id,compact);
    const bowl=id==='bowl';
    // The bowl's first visible row is 20%, the stand begins at 2%.
    // Keep the full crossbeam and feet inside a square-cornered hit target.
    const width=Math.max(size*.905,44.1/scale);
    const height=Math.max(size*(bowl?.82:1),44.1/scale);
    const left=key==='front'?bowl?Math.min(132-width,x-width/2):Math.max(288,x-width/2):x-width/2;
    const top=bowl?y-.33*size:y-height/2;
    Object.assign($(id).style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'});
    Object.assign($(id).firstElementChild.style,{width:size+'px',height:size+'px',left:x-left-size/2+'px',top:y-top-size/2+'px'});
  }
}
function footer(){
  $('hint').hidden=played;$('total').hidden=!prefs.count||!total;
  $('total').textContent=total+' 次';
}
function show(view){
  cleanup();
  const skin=catalog.get(view);
  key=skin.baseScene;
  play.dataset.theme=view;play.dataset.baseScene=key;
  play.toggleAttribute('data-original-ui',!!skin.preserve);
  play.dataset.skin=view;
  play.hidden=false;play.dataset.scene=key;
  $('sceneName').textContent=skin.title+(key==='front'?'，窗下静坐':'，画面题字“许愿”')+(skin.preserve?'。'+artNotice:'');
  document.querySelector('meta[name=theme-color]').content=deck[key].base;
  delete play.dataset.compact;lighting?.destroy();
  wood=key==='front'?dayFX:nightFX;
  const el=$('wood');el.removeAttribute('style');
  if(key!=='front')Object.assign(el.style,{left:'64px',top:'380px',width:'326px',height:'274px'});
  renderer=wood.buildWood(el,wood.scenes[key],frames[prefs.scene],key);
  layout();pad.disabled=false;footer();
  lighting=WoodlandIdle.mount({host:$('atmos'),plate:$('base'),theme:key,preserve:skin.preserve,
    motion:reduced,strength:'medium',auto:!dialog.open});
  lighting.canvas.dataset.theme=view;
}
function schedule(){if(!frame)frame=requestAnimationFrame(draw)}
// Only the two metal instruments wait for their release/impact. Wood has no queue.
function strike(next){
  const now=performance.now(),isWood=next.kind==='wood';
  const quiet=next.permission!==generation||muted();
  if(!quiet)sound(next.tone);
  if(isWood){
    total++;
    if(!reduced.matches){
      renderer.paint(wood.contact,false);active=now;
      const host=$('notes'),s=wood.scenes[key];
      if(shouldEmitNote(total,key))wood.note(host,s,next.id,false);
      motes(host,s.P,total,key);
    }
  }else resonance(next.kind,reduced.matches);
  played=true;footer();saveRound();
  pad.dispatchEvent(new CustomEvent('contact',{detail:{id:next.id,repeat:next.repeat,pace:prefs.pace,kind:next.kind,
    view:prefs.scene,tone:next.tone,muted:quiet,count:total,down:next.time,at:performance.now()}}));
}
function draw(){
  frame=0;
  const now=performance.now();
  while(queue.length&&now-queue[0].time>=18)strike(queue.shift());
  if(active!==null){
    const t=wood.contact+now-active;
    if(t>=wood.settle||reduced.matches){renderer.reset();active=null}
    else renderer.paint(t,false);
  }
  if(active!==null||queue.length)schedule();
}
function tap(kind,permission=ticket(),repeat=false){
  if(!key||dialog.open||play.hidden||pad.disabled||document.hidden)return;
  const next={kind,time:performance.now(),permission,tone:kind==='bowl'?prefs.tone:kind,repeat,id:++serial};
  if(permission===generation)unlock();
  if(kind==='wood')strike(next);
  else queue.push(next);
  if(active!==null||queue.length)schedule();
}
const woodHold=bindWoodHold();
// Each instrument is a sibling control. There is no shared document click handler.
// A contact belongs to one pointer and only fires on a same-target, stationary release.
for(const control of document.querySelectorAll('.metal[data-kind]')){
  const kind=control.dataset.kind;
  control.onpointerdown=e=>{
    e.stopPropagation();
    if(!e.isTrusted||!e.isPrimary||e.button!==0||owner||dialog.open||!key)return;
    e.preventDefault();owner={permission:ticket(),id:e.pointerId,control,x:e.clientX,y:e.clientY,discard:false};
    control.setPointerCapture(e.pointerId);unlock();
  };
  control.onpointermove=e=>{
    if(e.pointerId===owner?.id&&Math.hypot(e.clientX-owner.x,e.clientY-owner.y)>14)owner.discard=true;
  };
  control.onpointerup=e=>{
    e.stopPropagation();
    if(!e.isTrusted||owner?.id!==e.pointerId||owner.control!==control)return;
    const origin=owner;owner=null;
    if(origin.discard||Math.hypot(e.clientX-origin.x,e.clientY-origin.y)>14)return;
    if(document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-kind]')===control)tap(kind,origin.permission);
  };
  control.onpointercancel=control.onlostpointercapture=e=>{if(owner?.id===e.pointerId)owner=null};
  control.oncontextmenu=e=>e.preventDefault();
  control.onclick=e=>{
    e.stopPropagation();
    if(e.isTrusted&&!e.detail&&!owner)tap(kind,keysDown.get(control));
    keysDown.delete(control);
  };
  control.onkeydown=e=>{
    if(!['Enter',' '].includes(e.key))return;
    if(e.repeat)e.preventDefault();else keysDown.set(control,ticket());
  };
  control.onblur=()=>keysDown.delete(control);
}
function openSettings(){
  if(dialog.open||!key)return;
  cleanup();sync();
  $('open').setAttribute('aria-expanded','true');
  dialog.showModal();lighting?.pause();
  $('options').scrollTop=0;
  $('done').focus({preventScroll:true});
}
let outside=null;
function closeSettings(){
  if(!dialog.open)return;
  outside=null;cleanup();
  dialog.close();lighting?.resume();
  $('open').setAttribute('aria-expanded','false');
  $('open').focus({preventScroll:true});
}
$('open').onclick=openSettings;
$('done').onclick=closeSettings;
dialog.oncancel=e=>{e.preventDefault();closeSettings()};
// Always close after the full click, never expose the stage on pointerdown.
dialog.onpointerdown=e=>{
  outside=e.target===dialog&&e.isPrimary&&e.button===0?{x:e.clientX,y:e.clientY,id:e.pointerId}:null;
};
dialog.onpointerup=e=>{
  if(outside&&(e.target!==dialog||outside.id!==e.pointerId||Math.hypot(e.clientX-outside.x,e.clientY-outside.y)>12))outside=null;
};
dialog.onpointercancel=()=>outside=null;
dialog.onclick=e=>{
  if(outside&&e.target===dialog)closeSettings();
  outside=null;
};
dialog.onkeydown=e=>{
  if(e.repeat&&['Enter',' '].includes(e.key))e.preventDefault();
  if(e.key!=='Tab')return;
  const list=[...dialog.querySelectorAll('button:not(:disabled):not([tabindex="-1"]),input:checked,input:not([type=radio])')]
    .filter(el=>el.getClientRects().length);
  const first=list[0],end=list.at(-1);
  if(e.shiftKey&&document.activeElement===first){e.preventDefault();end.focus()}
  else if(!e.shiftKey&&document.activeElement===end){e.preventDefault();first.focus()}
};
$('try').onclick=async()=>{
  if(!dialog.open||muted())return;
  if(last?.preview||$('try').hasAttribute('data-playing')){fade();return}
  const id=++previewSerial;
  previewState(true);
  await Promise.race([unlock(),new Promise(resolve=>setTimeout(resolve,250))]);
  if(id!==previewSerial)return;
  sound(prefs.tone,true);
  if(!last?.preview)previewState(false);
};
$('vol').oninput=e=>{prefs.volume=Number(e.target.value);sync();remember()};
$('quiet').onchange=e=>{prefs.quiet=e.target.checked;sync();remember()};
$('counting').onchange=e=>{prefs.count=e.target.checked;sync();remember()};
$('options').onchange=e=>{
  const el=e.target;
  if(el.type!=='radio'||!el.checked)return;
  fade();prefs[el.name]=el.value;
  if(el.name==='scene')show(el.value);
  if(el.name==='pace')woodHold.syncMode();
  sync();remember();
};
window.addEventListener('resize',layout);
window.addEventListener('blur',cleanup);
window.addEventListener('pagehide',cleanup);
window.addEventListener('pageshow',e=>{if(e.persisted){sync();layout()}});
let suspendTimer;
document.addEventListener('visibilitychange',()=>{
  clearTimeout(suspendTimer);
  if(!document.hidden)return;
  cleanup();
  // Drain already-rendered quanta in silence before freezing the audio clock.
  suspendTimer=setTimeout(()=>{
    if(document.hidden&&ac?.state==='running')ac.suspend().catch(()=>{});
  },90);
});
reduced.addEventListener('change',()=>{if(reduced.matches){renderer?.reset();$('notes').replaceChildren()}});
async function boot(){
  const [sheet,plates]=await Promise.all([imageFrom(images.metals),Promise.all(skins.map(async skin=>{
    const img=await imageFrom(images[skin.id]).catch(()=>null);
    if(!skin.preserve){
      if(!img)throw Error('Missing base plate '+skin.id);
      return displaySurface(skin.id,img);
    }
    // Preserve the privately approved artwork verbatim. The header/footer are host layers.
    return img?.naturalWidth===780&&img.naturalHeight===1688?img:null;
  })),decode().catch(()=>{}),parkWoodAudio()]);
  metals=sheet;
  const complete=plates.every(Boolean);
  for(const [index,skin] of skins.entries()){
    if(skin.preserve&&!complete)continue;
    frames[skin.id]=plates[index];
    const label=$('skin').content.firstElementChild.cloneNode(true);
    label.querySelector('input').value=skin.id;
    if(skin.preserve)label.querySelector('input').setAttribute('aria-description',artNotice);
    label.querySelector('b').textContent=skin.title;
    const thumb=label.querySelector('canvas');
    // Keep decorative phone controls out of the small preview.
    const inset=skin.preserve?132:0;
    thumb.getContext('2d').drawImage(plates[index],0,inset,780,1688-2*inset,0,0,thumb.width,thumb.height);
    $('skins').append(label);
  }
  $('skins').style.setProperty('--skin-count',Object.keys(frames).length);
  if(!Object.hasOwn(frames,prefs.scene))prefs.scene=catalog.get(prefs.scene)?.baseScene||'stone';
  show(prefs.scene);sync();
  document.body.dataset.ready='true';
}
boot().catch(e=>{console.error(e);info('载入失败，请在浏览器中重新打开')});
