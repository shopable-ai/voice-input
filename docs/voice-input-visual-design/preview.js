'use strict';
// Offline design study. Each destination has a separate in-memory sample.
const $ = id => document.getElementById(id);
const phone = $('phone');
const params = new URLSearchParams(location.search);
const targets = {local:'本地文稿', panel:'测试电脑 · 面板', cursor:'测试电脑 · 光标'};
const theme = ['rose','aurora'].includes(params.get('theme')) ? params.get('theme') : 'cloud';
const emptyStart = !params.has('sample');
const base = emptyStart ? [] : ['周六早一点出发，沿着海岸线一直往南。赶在日落前，到白色灯塔下看海。',
  '带上相机和野餐垫，记得给小满留一个靠窗的位置。'];
const drafts = Object.fromEntries(Object.keys(targets).map(id => [id, base.map(text => ({text}))]));
const phrases = emptyStart ? ['明早六点，去山顶看日出。', '带上相机和三脚架。', '等第一缕阳光照亮云海。'] :
  ['回来的路上，去花店买一束玫瑰。', '如果天气好，就在海边多住一天。', '还想去看看清晨的潮汐。'];
const names = {plain:'普通文字', h1:'一级标题 H1', h2:'二级标题 H2', h3:'三级标题 H3', h4:'四级标题 H4',
  cancel:'取消本段', list:'无序列表', todo:'待办列表', quote:'引用', bold:'加粗', nl:'换行', nn:'双换行'};
const releaseActions = {cancel:'松手取消，滑回中心继续', list:'松手添加列表项', todo:'松手添加待办',
  quote:'松手设为引用', bold:'松手加粗', nl:'松手换行', nn:'松手换两行'};
let dest = 'local';
let capture = null;
let launcher = null;
let hintTimer;

// Only one timed layer. A new press supersedes the intro or the last receipt.
// The active gesture, transcript, timer, stop control and errors have no timeout.
function hint(kind, duration) {
  clearTimeout(hintTimer);
  phone.dataset.hint = kind;
  if (duration) hintTimer = setTimeout(() => { phone.dataset.hint = ''; }, duration);
}
function introduce() {
  if (!capture && !blocked() && !$('voice').hidden) {
    ready();
    hint('guide', 5000);
  }
}

for (const wave of document.querySelectorAll('.wave')) {
  [3,7,12,6,19,11,6,3].forEach((h,i) => {
    const bar = document.createElement('i');
    bar.style.setProperty('--height', h + 'px');
    bar.style.setProperty('--beat', -i * .09 + 's');
    bar.style.setProperty('--gleam', i * .07 + 's');
    wave.append(bar);
  });
}
const svgNS = 'http://www.w3.org/2000/svg';
const fan = document.createElementNS(svgNS, 'svg');
fan.id = 'fan';
fan.setAttribute('viewBox', '-180 -180 360 360');
for (let i = 0; i < 8; i++) {
  const group = document.createElementNS(svgNS, 'g');
  group.setAttribute('transform', 'rotate(' + i * 45 + ')');
  const path = document.createElementNS(svgNS, 'path');
  path.setAttribute('d', 'M30 0 C95 -30 144 -67 159 0 C144 67 95 30 30 0Z');
  group.append(path);
  fan.append(group);
}
$('compass').prepend(fan);

function applyView() {
  const theme = $('skin').value;
  const side = $('side').value;
  phone.classList.toggle('cloud', theme === 'cloud');
  phone.classList.toggle('aurora', theme === 'aurora');
  phone.classList.toggle('right', side === 'right');
  // Match keyboard order to the arrangement being compared.
  document.querySelector('header').prepend($(side === 'right' ? 'destination' : 'settings'));
  phone.classList.toggle('still', $('still').checked);
  describeDraft();
  $('sample').textContent = emptyStart ? '试读长稿' : '返回空稿';
  $('sample').href = '?theme=' + theme + '&side=' + side + (emptyStart ? '&sample' : '');
  $('name').textContent = $('skin').selectedOptions[0].textContent;
  document.title = $('name').textContent + ' · 话就绪设计预览';
  $('tip').firstChild.data = theme === 'rose' ? '按住花心，拖动选择排版。' : '按住语音球，拖动选择排版。';
  for (const [id,value] of [['themes',theme],['positions',side]]) {
    for (const el of $(id).children) el.setAttribute('aria-pressed', el.dataset.value === value);
  }
}
$('skin').value = theme;
$('side').value = (params.get('side') || (theme === 'rose' ? 'left' : 'right')) === 'right' ? 'right' : 'left';
$('still').checked = matchMedia('(prefers-reduced-motion:reduce)').matches;
for (const id of ['skin','side','still']) $(id).onchange = applyView;
for (const [group,id] of [['themes','skin'],['positions','side']]) {
  for (const el of $(group).children) el.onclick = () => {
    $(id).value = el.dataset.value;
    applyView();
    if (id === 'skin') introduce();
  };
}
applyView();

function describeDraft() {
  if (phone.classList.contains('cloud') && !$('voice').hidden) $('reading').setAttribute('aria-describedby','summary');
  else $('reading').removeAttribute('aria-describedby');
}
function showDraft() {
  $('draft').classList.toggle('empty', !drafts[dest].length);
  if (emptyStart) document.querySelector('h1').textContent = '日出计划';
  $('text').replaceChildren(...drafts[dest].map(({text,format}) => {
    const p = document.createElement('p');
    p.textContent = text;
    if (format) p.className = format;
    return p;
  }));
  // Present the tail separately so the home screen never becomes a small scroll view.
  $('summary').firstElementChild.textContent = drafts[dest].slice(-2).map(p => p.text.trimEnd()).join('\n');
  const text = $('text');
  text.scrollTop = drafts[dest].length > base.length ? text.scrollHeight : 0;
  text.onscroll = () => text.classList.toggle('scrolled', text.scrollTop > 0);
  text.onscroll();
}
function blocked() { return dest !== 'local' && $('offline').checked; }
function destination() { return {local:'本地文稿', panel:'电脑面板', cursor:'电脑光标处'}[dest]; }
function ready() {
  hint(blocked() ? 'error' : '');
  $('device').setAttribute('href', dest === 'local' ? '#paper' : '#screen');
  $('target').textContent = targets[dest];
  $('destination').setAttribute('aria-label', '切换文字去向，当前为' + targets[dest]);
  $('choice').textContent = blocked() ? '测试电脑离线' : '按住说话';
  $('outcome').textContent = blocked() ? '请检查电脑连接或切换到本地文稿' : '松手写入' + destination() + '　·　上滑取消';
}
$('offline').onchange = ready;
$('reading').onclick = () => {
  const expanded = $('voice').hidden = !$('voice').hidden;
  $('again').disabled = expanded;
  $('reading').setAttribute('aria-pressed', expanded);
  $('reading').setAttribute('aria-label', expanded ? '收起文稿' : '展开文稿');
  describeDraft();
  if (expanded && phone.classList.contains('cloud')) $('text').scrollTop = 0;
};
showDraft();
ready();
$('again').onclick = introduce;
$('replay').onclick = () => {
  closeDrawer();
  if ($('voice').hidden) $('reading').click();
  introduce();
};
// Remember just the first visit, never a transcript or device choice.
function firstLook() {
  if (document.hidden) return;
  document.removeEventListener('visibilitychange', firstLook);
  const key = 'voice-design-guide-v1';
  try {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, 'seen');
  } catch { /* File previews may disable storage. */ }
  introduce();
}
if (document.hidden) document.addEventListener('visibilitychange', firstLook);
else firstLook();

// Keep the close control and section switches outside the scrolling page.
function tab(index) {
  Array.from($('tabs').children).forEach((el,i) => {
    el.setAttribute('aria-pressed', i === index);
    $('panels').children[i].hidden = i !== index;
  });
  $('panels').scrollTop = 0;
}
Array.from($('tabs').children).forEach((el,i) => { el.onclick = () => tab(i); });
function openDrawer(source) {
  if (capture) return;
  launcher = source;
  const settings = source === $('settings');
  $('title').textContent = settings ? '设置' : '下一段文字去向';
  $('targets').hidden = settings;
  $('tabs').hidden = $('panels').hidden = !settings;
  tab(0);
  for (const el of document.querySelectorAll('[data-id]')) el.setAttribute('aria-pressed', el.dataset.id === dest);
  $('home').inert = document.querySelector('.studio').inert = true;
  $('overlay').hidden = false;
  $('exit').focus({preventScroll:true});
}
function closeDrawer() {
  $('overlay').hidden = true;
  $('home').inert = document.querySelector('.studio').inert = false;
  launcher.focus({preventScroll:true});
  launcher = null;
}
for (const el of document.querySelectorAll('[data-id]')) el.onclick = () => {
  if (dest !== el.dataset.id) {
    if ($('voice').hidden && !drafts[el.dataset.id].length) $('reading').click();
    dest = el.dataset.id;
    showDraft();
    ready();
  }
  closeDrawer();
};
$('settings').onclick = () => openDrawer($('settings'));
$('destination').onclick = () => openDrawer($('destination'));
$('exit').onclick = closeDrawer;
$('overlay').onclick = e => { if (e.target === $('overlay')) closeDrawer(); };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (launcher) closeDrawer();
    else if (capture) finish(true);
    else if ($('voice').hidden) $('reading').click();
  }
  if (!launcher || e.key !== 'Tab') return;
  const controls = [...$('dialog').querySelectorAll('button,select,input,a')].filter(el => el.getClientRects().length);
  const first = controls[0], last = controls.at(-1);
  if (e.shiftKey ? document.activeElement === first : document.activeElement === last) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }
});

// Same eight sectors, radial thresholds and hysteresis as voice-input.html.
const sectors = ['h3','bold','nl','quote','h2','list','cancel','todo'];
const far = {0:'h4',2:'nn',4:'h1'};
function move(e) {
  const c = capture;
  if (!c || c.pointer !== e.pointerId) return;
  const dx = e.clientX - c.x, dy = e.clientY - c.y;
  const r = Math.hypot(dx,dy);
  const a = Math.atan2(dy,dx) / (Math.PI/4);
  let sector = (Math.round(a)+8)%8;
  if (c.sector !== null && Math.abs((a - c.sector + 12)%8 - 4) <= .5 + 4/45) sector = c.sector;
  const limit = (sector === 2 ? c.down : 75) - (c.sector === sector && c.far ? 8 : 0);
  if (r < (c.sector === null ? 28 : 23)) sector = null;
  c.far = Boolean(far[sector]) && r >= limit;
  c.sector = sector;
  const format = sector === null ? 'plain' : c.far ? far[sector] : sectors[sector];
  if (c.format !== format) { c.format = format; feedback(); }
}
function feedback() {
  const {format,sector,pointer} = capture;
  phone.classList.toggle('picked', format !== 'plain');
  phone.classList.toggle('cancelling', format === 'cancel');
  const tier = far[sector] ? (capture.far ? '远档 · ' : '近档 · ') : '';
  if (format === 'plain') {
    $('choice').textContent = (pointer === null ? '点「停止」写入' : '松手写入') + destination();
    $('outcome').textContent = pointer === null ? '' : '滑动选格式　·　上滑取消';
  } else if (phone.classList.contains('cloud')) {
    $('choice').textContent = releaseActions[format] || '松手设为' + names[format];
    $('outcome').textContent = '';
  } else {
    $('choice').textContent = tier + names[format];
    $('outcome').textContent = format === 'cancel' ? releaseActions.cancel : '松手写入' + destination();
  }
  const brief = /^h[1-4]$/.test(format) ? format.toUpperCase() : names[format];
  $('cue').textContent = format === 'plain' ? '' : tier + brief;
  for (const el of document.querySelectorAll('.guide')) el.classList.toggle('chosen', el.dataset.key === format);
  Array.from(fan.children).forEach((el,i) => el.firstChild.classList.toggle('lit', i === sector));
}
function tick() {
  const ms = performance.now() - capture.start;
  const seconds = Math.floor(ms/1000);
  const pad = n => String(n).padStart(2,'0');
  const clock = pad(Math.floor(seconds/60)) + ':' + pad(seconds%60);
  const value = (capture.pointer === null ? '停止' : '听写中') + '　' + clock;
  if ($('state').textContent !== value) $('state').textContent = value;
  const text = capture.phrase.slice(0,1+Math.floor(ms/220));
  // The preview has no audio input. Ease back at punctuation and after speech.
  phone.classList.toggle('quiet', /[，。]/.test(text.at(-1)));
  if ($('caption').textContent !== text) $('caption').textContent = text;
}
function begin(e) {
  if (capture || launcher) return;
  if (blocked()) { ready(); return; }
  if (e) $('hold').setPointerCapture(e.pointerId);
  const room = phone.getBoundingClientRect().bottom - (e?.clientY || 0) - 8;
  capture = {pointer:e?.pointerId ?? null, x:e?.clientX, y:e?.clientY, start:performance.now(),
    down:Math.min(100,Math.max(56,Math.floor(room))), format:'plain', sector:null,
    phrase:phrases[(drafts[dest].length-base.length)%phrases.length], timer:setInterval(tick,100)};
  phone.classList.add('live');
  phone.classList.toggle('held', !!e);
  hint('guide', 2000);
  document.querySelector('.studio').inert = true;
  for (const id of ['settings','destination','reading']) $(id).disabled = true;
  $('tap').disabled = Boolean(e);
  $('tap').removeAttribute('aria-label');
  if (!e) {
    $('glyph').setAttribute('href','#stop');
    $('hold').setAttribute('aria-label','停止');
  }
  feedback();
  tick();
}
function finish(cancel) {
  if (!capture) return;
  const {format,phrase,timer} = capture;
  capture = null;
  clearInterval(timer);
  phone.classList.remove('live','held','picked','cancelling','quiet');
  document.querySelector('.studio').inert = false;
  hint('result', 2000);
  document.querySelectorAll('.chosen,.lit').forEach(el => el.classList.remove('chosen','lit'));
  for (const id of ['settings','destination','reading','tap']) $(id).disabled = false;
  $('glyph').setAttribute('href','#mic');
  $('hold').setAttribute('aria-label','按住说话');
  $('state').textContent = '轻点录音';
  $('tap').setAttribute('aria-label','轻点模拟录音');
  $('cue').textContent = '';
  $('caption').textContent = '';
  if (cancel || format === 'cancel') {
    $('choice').textContent = '已取消本段';
    $('outcome').textContent = phone.classList.contains('cloud') ? '' : '没有写入' + destination();
    return;
  }
  const prefix = {list:'• ',todo:'☐ '}[format] || '';
  const suffix = {nl:'\n',nn:'\n\n'}[format] || '';
  drafts[dest].push({text:prefix + phrase + suffix,format});
  showDraft();
  $('choice').textContent = (dest === 'local' ? '已写入' : '已模拟写入') + destination();
  $('outcome').textContent = phone.classList.contains('cloud') ? '' : names[format] + '　·　按住继续';
}
$('tap').onclick = () => capture ? finish(false) : begin();
$('hold').onpointerdown = e => { if (e.isPrimary && e.button === 0 && !capture) begin(e); };
$('hold').onpointermove = move;
$('hold').onpointerup = e => {
  if (capture?.pointer !== e.pointerId) return;
  move(e);
  finish(false);
};
$('hold').onclick = e => {
  if (capture?.pointer === null) finish(false);
  else if (!capture && e.detail === 0) begin();
};
$('hold').oncontextmenu = e => e.preventDefault();
$('hold').onlostpointercapture = $('hold').onpointercancel = e => {
  if (capture?.pointer === e.pointerId) finish(true);
};
window.addEventListener('blur', () => finish(true));
document.addEventListener('visibilitychange', () => {
  phone.classList.toggle('background', document.hidden);
  if (document.hidden) finish(true);
});
