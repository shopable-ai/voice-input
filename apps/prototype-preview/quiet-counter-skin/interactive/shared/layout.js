'use strict';
// Imported from preview-cloudsea-qa6.js via checks/import.cjs. Local simulation only.
const text = $('text');
let thumbTimer;
function hideThumb() {
  clearTimeout(thumbTimer);
  $('thumb').classList.remove('visible');
}
// Measure on user scroll only. The marker overlays the margin, never the text.
let scrollIntent = false;
for (const event of ['wheel','touchstart','keydown','pointerdown']) {
  text.addEventListener(event, () => { scrollIntent = true; }, {passive:true});
}
function updateEdges() {
  text.classList.toggle('scrolled', text.scrollTop > 0);
  text.classList.toggle('more', text.scrollHeight - text.scrollTop > text.clientHeight + 1);
}
new ResizeObserver(updateEdges).observe(text);
text.onscroll = () => {
  updateEdges();
  const range = text.scrollHeight - text.clientHeight;
  if (!scrollIntent || range <= 0 || !text.clientHeight) return;
  const thumb = $('thumb');
  const height = Math.min(text.clientHeight, Math.max(18, text.clientHeight ** 2 / text.scrollHeight));
  thumb.style.height = height + 'px';
  thumb.style.top = (text.clientHeight-height)*Math.max(0, Math.min(1, text.scrollTop / range)) + 'px';
  thumb.classList.add('visible');
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(hideThumb, 650);
};
const divider = $('divider');
let voiceLayout = restored.voiceLayout === 'split' ? 'split' : 'full', drag, dragged;
function setLayout(mode) {
  if (capture || drag) return;
  const reading = mode === 'text';
  const previous = phone.dataset.layout;
  if (!reading) voiceLayout = mode;
  hideThumb();
  scrollIntent = false;
  phone.dataset.layout = $('layout').value = mode;
  $('voice').hidden = $('again').disabled = reading;
  $('reading').hidden = !reading;
  $('readItem').setAttribute('aria-pressed',reading);
  $('reading').setAttribute('aria-pressed', reading);
  $('reading').title = reading ? '返回语音' : '纯文本';
  $('reading').setAttribute('aria-label', $('reading').title);
  $('reading').querySelector('use').setAttribute('href', reading ? (voiceLayout === 'split' ? '#split' : '#voiceView') : '#paper');
  divider.title = mode === 'split' ? '上拖全屏语音，下拖纯文本' : (reading ? '返回半屏语音' : '下拉展开文稿');
  divider.setAttribute('aria-label', (mode === 'split' ? '全屏语音' : '半屏语音') + '，' + divider.title);
  if (previous === 'full') text.scrollTop = mode === 'split' && localDraft.length > base.length ? text.scrollHeight : 0;
  text.onscroll();
  syncControls();
  if (reading) dismissIntro();

}
$('reading').onclick = () => setLayout($('voice').hidden ? voiceLayout : 'text');
$('summary').onclick = () => {
  setLayout('text');
  text.focus({preventScroll:true});
};

// One captured pointer belongs to the divider until release, even over the mic.
// Move the edge of the paper with it without changing the recording hit area.
divider.onpointerdown = e => {
  if (capture || launcher || drag || !e.isPrimary || e.button !== 0) return;
  const home = $('home').getBoundingClientRect();
  const rect = divider.getBoundingClientRect();
  divider.setPointerCapture(e.pointerId);
  dragged = false;
  drag = {pointer:e.pointerId, start:e.clientY, origin:rect.top + rect.height/2 - home.top,
    height:home.height};
};
divider.onpointermove = e => {
  if (drag?.pointer !== e.pointerId) return;
  const dy = e.clientY - drag.start;
  if (!dragged && Math.abs(dy) < 6) return;
  if (!dragged) dismissIntro();
  dragged = true;
  const y = Math.min(drag.height-22, Math.max(22, drag.origin + dy));
  phone.classList.add('dragging');
  phone.style.setProperty('--drag-y', y+'px');
  // The full-screen tray has open sky above it. Let the expanding page take
  // that space first so the mic stays on screen until the last part of a drag.
  const offset = y - drag.origin;
  const shift = phone.dataset.layout === 'full' ? Math.max(offset / 2, offset - drag.height * .22) : offset;
  phone.style.setProperty('--shift', shift+'px');
};
function endDrag(e) {
  if (!drag || (e && drag.pointer !== e.pointerId)) return;
  const {origin,height,start} = drag;
  drag = null;
  phone.classList.remove('dragging');
  phone.style.removeProperty('--drag-y');
  phone.style.removeProperty('--shift');
  if (e?.type !== 'pointerup' || !dragged) return;
  const mode = phone.dataset.layout;
  const delta = (e.clientY - start) / height;
  if (Math.abs(delta) < .08) return;
  const position = origin / height + delta;
  if (delta > 0) setLayout(mode === 'full' && position < .76 ? 'split' : 'text');
  else setLayout(mode === 'text' && position > .22 ? 'split' : 'full');
}
divider.onpointerup = divider.onpointercancel = divider.onlostpointercapture = endDrag;
// Wait for the native click on a tap. Moving the button on pointerup would
// deliver the following touch-generated click to the mic underneath it.
divider.ontouchend = e => { if (dragged && e.cancelable) e.preventDefault(); };
divider.onclick = e => {
  if (!dragged || e.detail === 0) setLayout(phone.dataset.layout === 'split' ? 'full' : 'split');
};
divider.onkeydown = e => {
  const modes = ['full','split','text'];
  const index = modes.indexOf(phone.dataset.layout);
  const next = {ArrowUp:Math.max(0,index-1), ArrowDown:Math.min(2,index+1), Home:0, End:2}[e.key];
  if (next !== undefined) { e.preventDefault(); setLayout(modes[next]); }
};
