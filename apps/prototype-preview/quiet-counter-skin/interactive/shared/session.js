'use strict';
// Shared capture lifecycle. Freeze the receiver, origin and downward threshold on press.
const $ = id => document.getElementById(id);
const phone=$('phone'), params=new URLSearchParams(location.search);
const svgNS='http://www.w3.org/2000/svg';
const restored={}; // No saved text, device, audio or recording across visits.
const base=!params.has('sample')||params.has('empty')?[]:['窗外的竹叶动了，屋里很安静。','今天想把脚步放慢一点。'];
const localDraft=base.map(text=>({text}));
const phrases=['傍晚去公园走一圈','回家前买一束花','给阳台的茉莉浇水','早起看第一缕阳光'];
const longPhrase='趁傍晚还有一点光，去公园散步，回来路上记得买花。';
let dest='local', launcher=null, capture=null, hintTimer;
const locking=['settings','more','reading','local','computer','divider','summary'];
function hint(kind, ms=0) {
  clearTimeout(hintTimer);
  phone.dataset.hint=kind;
  $('again').setAttribute('aria-pressed',kind==='guide');
  $('again').textContent=kind==='guide'?'收起手势提示':'显示手势提示';
  if (ms) hintTimer=setTimeout(()=>hint(''),ms);
}
function dismissIntro(){if(!capture && phone.dataset.hint==='guide') hint('')}
function firstLook(){dismissIntro()}
function guide() {
  if (capture||launcher||drag||blocked()) return;
  if ($('voice').hidden) setLayout(voiceLayout);
  hint(phone.dataset.hint==='guide'?'':'guide');
}
function move(e) {
  const c=capture;
  if (!c||c.pointer!==e.pointerId) return;
  const next=tray.track(c,e);
  if (next!==c.format) {
    c.format=next;
    feedback();
    tray.mark(next);
    gestureFeedback('move',next);
  }
}
function tick() {
  if(!capture) return;
  const elapsed=performance.now()-capture.start;
  const seconds=Math.floor(elapsed/1000);
  const time=[Math.floor(seconds/60),seconds%60].map(i=>String(i).padStart(2,'0')).join(':');
  const partial=capture.phrase.slice(0,1+Math.floor(elapsed/(capture.long?60:175)));
  $('state').textContent=(capture.pointer===null?'停止':'模拟听写')+'　'+time;
  phone.classList.toggle('quiet',/[，。]/.test(partial.at(-1)));
  if ($('caption').textContent!==partial) {
    $('caption').textContent=partial;
    $('caption').scrollTop=$('caption').scrollHeight;
  }
}
function begin(e) {
  if (capture||launcher||drag||$('voice').hidden||$('draftEdit').open) return;
  closePicker(false);
  if (blocked()) return ready();
  if (e && e.pointerId!==-1) $('hold').setPointerCapture(e.pointerId);
  setRailExpanded(false);
  const receiver=dest==='local'?null:computer;
  const index=receiver?receiver.received.length:Math.max(0,localDraft.length-base.length);
  const long=$('longCaption').checked;
  capture={surface:e?.currentTarget===$('home'),pointer:e?.pointerId??null,x:e?.clientX,y:e?.clientY,start:performance.now(),receiver,long,
    down:VoiceGesture.downThreshold(phone.getBoundingClientRect().bottom-(e?.clientY||0)),
    format:'plain',phrase:long?longPhrase:phrases[index%phrases.length]};
  gestureFeedback('start');
  phone.classList.add('live');
  phone.classList.toggle('held',!!e);
  hint('guide',2000);
  tray.begin(capture);
  document.querySelector('.studio').inert=true;
  for(const id of locking) $(id).disabled=true;
  $('tap').disabled=!!e;
  $('tap').setAttribute('aria-label',e?'模拟听写中':'停止');
  $('hold').setAttribute('aria-label',e?'松手写入，上滑取消':'停止');
  capture.timer=setInterval(tick,70);
  feedback();tick();
}
function finish(cancel=false) {
  if (!capture) return;
  const {phrase,format,timer,receiver}=capture;
  capture=null;
  clearInterval(timer);
  const cancelled=cancel||format==='cancel';
  gestureFeedback(cancelled?'silence':'release');
  phone.classList.remove('live','held','cancelling','picked','quiet');
  tray.release(cancelled);
  $('cue').textContent='';
  document.querySelectorAll('#fan .lit').forEach(el=>el.classList.remove('lit'));
  delete phone.dataset.format;
  document.querySelector('.studio').inert=false;
  for(const id of [...locking,'tap']) $(id).disabled=false;
  for(const el of $('compass').children) el.classList.remove('chosen');
  $('hold').setAttribute('aria-label','按住说话');
  $('tap').setAttribute('aria-label','轻点模拟录音');
  $('caption').textContent='';
  $('outcome').textContent='';
  updateIdleVoice();
  hint('result',2000);
  if(cancelled){$('choice').textContent='已取消';return}
  const prefix={list:'• ',todo:'☐ '}[format]||'';
  const suffix={nl:'\n',nn:'\n\n'}[format]||'';
  const segment={text:prefix+phrase+suffix,format};
  if (receiver) {
    receiver.received.push(segment);
    $('choice').textContent='已模拟发送到'+deviceLabel(receiver);
  } else {
    localDraft.push(segment);
    showDraft();
    $('choice').textContent='已写入本地文稿';
  }
}
function interrupt() {
  closePicker(false);endDrag();
  if (capture) finish(true);
  else gestureFeedback('silence');
}
// The full voice surface delegates to the same controller as the visual anchor.
// Only the unobstructed home surface can opt in. Never recruit a child button,
// a menu dismissal, a text hit, the top bar, or a second contact.
$('home').addEventListener('pointerdown',e=>{
  const home=e.currentTarget;
  if(phone.dataset.layout!=='full'||capture||drag||launcher||home.inert||
     !e.isPrimary||e.button!==0||!picker.hidden||!$('morePanel').hidden)return;
  const original=e.pointerType==='touch'?document.elementFromPoint(e.clientX,e.clientY):e.target;
  if(original!==home||e.clientY<home.querySelector('header').getBoundingClientRect().bottom)return;
  if(e.target!==home&&!$('hold').contains(e.target))return;
  e.preventDefault();begin(e);
});
$('home').addEventListener('contextmenu',e=>{if(capture?.surface)e.preventDefault()});
let outsideVoiceTouch=false;
$('hold').onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return;
  // A retargeted touch can dispatch a second, adjusted click in hands-free mode.
  outsideVoiceTouch=e.pointerType==='touch'&&!$('hold').contains(document.elementFromPoint(e.clientX,e.clientY));
  if(outsideVoiceTouch){e.preventDefault();return}
  if(!capture)begin(e);
};
$('hold').onpointermove=move;
$('hold').onpointerup=e=>{
  if(capture?.pointer!==e.pointerId)return;
  move(e);finish();
};
$('hold').oncontextmenu=e=>e.preventDefault();
$('hold').onpointercancel=$('hold').onlostpointercapture=e=>{
  if(capture?.pointer===e.pointerId)finish(true);
};
$('hold').onclick=e=>{
  if(outsideVoiceTouch&&e.detail){outsideVoiceTouch=false;return}
  if(capture?.pointer===null)finish();
  else if(!capture&&e.detail===0)begin();
};
$('tap').onclick=()=>{
  if(!capture)begin();
  else if(capture.pointer===null)finish();
};
window.addEventListener('blur',interrupt);
window.addEventListener('pagehide',interrupt);
document.addEventListener('visibilitychange',()=>{if(document.hidden)interrupt()});
