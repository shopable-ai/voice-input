'use strict';
// Offline design study. Each destination has a separate in-memory sample.
const $ = id => document.getElementById(id);
const phone = $('phone');
const params = new URLSearchParams(location.search);
// Select a mode without opening an audio device until the first gesture.
const feedbackMode = params.get('feedback');
$('interaction').value = ['meow','off','haptic'].includes(feedbackMode) ? feedbackMode : 'piano';
let interaction;
const theme = ['rose','aurora'].includes(params.get('theme')) ? params.get('theme') : 'cloud';
const emptyStart = !params.has('sample');
const base = emptyStart ? [] : ['周六早一点出发，沿着海岸线一直往南。赶在日落前，到白色灯塔下看海。',
  '带上相机和野餐垫，记得给小满留一个靠窗的位置。'];
if (params.get('sample') === 'long') base.push(
  '上次经过小镇时，面包店刚开门。这回想买两个热乎的盐面包，在码头坐一会儿，等第一班渡船离岸。',
  '沿海的小路有一段要下车走。把车停在旧邮局对面，过了石桥，右手边有条台阶一直通向沙滩。',
  '小满想捡几块扁扁的石头，试试看能打几个水漂。记得给她带一套干衣服。',
  '午饭就在渔港吃。之前那家小馆的老板说，下次来可以试试当天的鱼汤面。',
  '下午去看看灯塔。退潮的时候，礁石之间会留下一个个小水塘，仔细找能看见透明的小虾。',
  '太阳快落山时，把野餐垫铺到坡顶。相机架低一点，拍一张三个人的合影。',
  '天黑前沿原路回来。要是云散了，就在石桥边多留十分钟，等灯塔亮起来。',
  '周日不设闹钟，醒了再决定什么时候出发。',
  '回家之前，给外婆寄一张明信片。');
const newDraft = () => base.map(text => ({text}));
function pairedDevice(id, name, icon, mode = 'cursor') {
  return {id, name, icon, mode, offline:false, cursor:newDraft(), panel:newDraft()};
}
const available = [pairedDevice('desk','测试电脑','screen'), pairedDevice('laptop','随行电脑','laptop','panel'),
  pairedDevice('study','书房电脑','screen')];
const computers = params.get('paired') === '0' ? [] : available.slice(0,2);
let computer = computers[0];
// Changing the device swaps both computer documents, never the phone document.
const drafts = {local:newDraft(), get cursor() { return computer?.cursor; }, get panel() { return computer?.panel; }};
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
let firstLookPending = true;

// Only one timed layer. A new press supersedes the intro or the last receipt.
// The active gesture, transcript, timer, stop control and errors have no timeout.
function hint(kind, duration, onEnd) {
  clearTimeout(hintTimer);
  phone.dataset.hint = kind;
  if (duration) hintTimer = setTimeout(() => {
    phone.dataset.hint = '';
    onEnd?.();
  }, duration);
}
function introduce(onEnd, duration = 5000) {
  if (!capture && !blocked() && !$('voice').hidden) {
    ready();
    hint('guide', duration, onEnd);
  }
}
async function remind() {
  if (drag || launcher || document.hidden || $('voice').hidden) return;
  hint('reminder');
  // Start reading time at full opacity. Reduced motion skips both transitions.
  await Promise.allSettled($('reminder').getAnimations().map(animation => animation.finished));
  if (phone.dataset.hint === 'reminder') hint('reminder', 3000);
}
function dismissIntro() {
  if (!capture && ['guide','reminder'].includes(phone.dataset.hint)) hint('');
}

// The idle button is complete in the HTML. Mirror it only for the live timer.
const tapWave = $('tap').querySelector('svg.wave');
if (tapWave) $('tap').append(tapWave.cloneNode(true));
// Keep the mic and desktop mark independent. This also fills older HTML trays.
for (const wave of document.querySelectorAll('span.wave')) {
  [3,7,12,6,19,11,6,3].forEach((h,i) => {
    const bar = document.createElement('i');
    bar.style.setProperty('--height', h + 'px');
    bar.style.setProperty('--beat', -i * .09 + 's');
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

// Toolbar, desktop controls and the drawer share the same page-local choices.
const switches = {themes:'skin', layouts:'layout', effects:'effect', feedbackModes:'interaction'};
function syncControls() {
  $('feedbackDemo').hidden = $('interaction').value === 'off' && !$('interaction').disabled;
  for (const [group,input] of Object.entries(switches)) {
    for (const el of $(group).children) el.setAttribute('aria-pressed', el.dataset.value === $(input).value);
  }
  const sample = new URLSearchParams({theme:$('skin').value, side:$('side').value,
    layout:$('layout').value, effect:$('effect').value, feedback:$('interaction').value});
  if (params.get('paired') === '0') sample.set('paired','0');
  if (emptyStart) {
    sample.set('sample','long');
    if ($('layout').value === 'full') sample.set('layout','split');
  }
  $('sample').textContent = emptyStart ? '试读长稿' : '返回空稿';
  $('sample').href = '?' + sample;
}
function applyView() {
  const theme = $('skin').value;
  phone.classList.toggle('cloud', theme === 'cloud');
  phone.classList.toggle('aurora', theme === 'aurora');
  const right = $('side').value === 'right';
  // Keep the outermost button and keyboard order in sync after switching sides.
  document.querySelector('header').prepend($(right ? 'destination' : 'tools'));
  $('tools').prepend($(right ? 'reading' : 'settings'));
  phone.classList.toggle('still', $('still').checked);
  $('effects').hidden = $('effect').parentElement.hidden = theme !== 'cloud';
  $('name').textContent = $('skin').selectedOptions[0].textContent;
  document.title = $('name').textContent + ' · 语链设计预览';
  $('tip').firstChild.data = theme === 'rose' ? '按住花心，拖动选择排版。' : '按住语音球，拖动选择排版。';
  syncControls();
}

// Keep the middle of the lens clear for the microphone. Negative delays
// populate both sides immediately, including the static reduced-motion view.
function applyEffect() {
  const effect = $('effect').value;
  phone.dataset.effect = effect;
  const field = $('sparks');
  field.replaceChildren();
  if (effect !== 'off') {
    const points = [[21,50,12],[69,75,13],[34,25,9],[80,36,10],[36,77,10],[63,21,9],
      [24,67,6],[76,56,7],[50,82,6],[23,36,5],[49,18,6],[72,25,4],[16,59,5],[82,67,5]];
    points.forEach(([x,y,size],i) => {
      const spark = document.createElementNS(svgNS, 'svg');
      const use = document.createElementNS(svgNS, 'use');
      use.setAttribute('href', '#' + (i < 6 ? effect : 'star'));
      spark.append(use);
      spark.style.cssText = 'left:'+x+'%; top:'+y+'%; width:'+size+'%; animation-duration:'+
        (3 + (i % 5)*.53)+'s; animation-delay:-'+(1.2+i*1.81)+'s';
      field.append(spark);
    });
  }
  syncControls();
}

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
function showDraft() {
  const entries = drafts[dest];
  const empty = !entries.length;
  $('draft').classList.toggle('empty', empty);
  $('summary').hidden = empty;
  $('summary').firstElementChild.textContent = entries.slice(-2).map(p => p.text.trimEnd()).join('\n');
  if (emptyStart) document.querySelector('h1').textContent = '日出计划';
  scrollIntent = false;
  hideThumb();
  text.replaceChildren(...entries.map(({text,format}) => {
    const p = document.createElement('p');
    p.textContent = text;
    if (format) p.className = format;
    return p;
  }));
  text.scrollTop = entries.length > base.length ? text.scrollHeight : 0;
  text.onscroll();
}
function blocked() { return dest !== 'local' && computer.offline; }
function destination() { return {local:'本地文稿', panel:'电脑面板', cursor:'电脑光标处'}[dest]; }
function modeName(device) { return device.mode === 'panel' ? '面板' : '光标'; }
function ready() {
  hint(blocked() ? 'error' : '');
  const local = dest === 'local';
  const button = $('computer');
  $('local').setAttribute('aria-pressed', local);
  button.setAttribute('aria-pressed', !local);
  button.classList.toggle('offline', blocked());
  button.querySelector('use').setAttribute('href', '#' + (local ? 'screen' : computer.icon));
  const label = local ? '选择或配对电脑' : computer.name + ' · ' + modeName(computer) + (computer.offline ? '（离线）' : '');
  button.title = local ? '查看电脑列表与配对选项' : label + '，点按切换或配对电脑';
  button.setAttribute('aria-label', label);
  $('choice').textContent = blocked() ? computer.name + '离线' : '按住说话';
  $('outcome').textContent = blocked() ? '请检查电脑连接或切换到本地文稿' : '松手写入' + destination() + '　·　上滑取消';
}
function chooseDestination(next, device = computer) {
  if (capture || drag) return;
  if (dest === next && device === computer) return ready();
  computer = device;
  dest = next;
  ready();
  if ($('voice').hidden && !drafts[dest].length) setLayout(voiceLayout);
  showDraft();
}

// Opening the list is a disclosure, not a change of destination.
const picker = $('devicePicker');
function closePicker(restore = true) {
  if (picker.hidden) return;
  picker.hidden = $('pickerBackdrop').hidden = true;
  $('computer').setAttribute('aria-expanded', 'false');
  if (restore) $('computer').focus({preventScroll:true});
}
function openPicker(added) {
  if (capture || drag || launcher) return;
  dismissIntro();
  const route = dest === 'local' ? '本地文稿' : computer.name;
  picker.setAttribute('aria-description', (added ? '已配对' + added.name + '。' : '') + '当前去向为' + route + '，点选后切换。');
  $('deviceNotice').textContent = computers.length ? '' : '暂无已配对电脑';
  $('deviceList').replaceChildren(...computers.map(device => {
    const row = $('deviceItem').content.firstElementChild.cloneNode(true);
    row.dataset.device = device.id;
    row.setAttribute('aria-pressed', device === computer && dest !== 'local');
    row.disabled = device.offline;
    row.querySelector('b').textContent = device.name;
    const detail = (device.offline ? '离线' : '在线') + ' · ' + (device.mode === 'panel' ? '面板文稿' : '电脑光标处');
    row.setAttribute('aria-description', detail);
    row.title = device.name + ' · ' + detail;
    row.onclick = () => {
      chooseDestination(device.mode, device);
      closePicker();
    };
    return row;
  }));
  picker.hidden = $('pickerBackdrop').hidden = false;
  $('computer').setAttribute('aria-expanded','true');
  picker.scrollTop = 0;
  const preferred = !added && blocked() ? $('manageComputers') :
    picker.querySelector('[data-device="'+(added || computer)?.id+'"]:enabled');
  (preferred || picker.querySelector('button:enabled')).focus();
}
$('local').onclick = () => { closePicker(false); chooseDestination('local'); };
$('computer').onclick = () => picker.hidden ? openPicker() : closePicker();
$('pickerBackdrop').onclick = () => closePicker();
// Keep the button and non-modal list together when focus moves between them.
function outsidePicker(e) {
  if (!picker.hidden && !picker.contains(e.target) && !$('computer').contains(e.target) && e.target !== $('pickerBackdrop')) closePicker(false);
}
document.addEventListener('focusin', outsidePicker);
document.addEventListener('pointerdown', outsidePicker);
picker.onkeydown = e => {
  if (!['ArrowUp','ArrowDown','Home','End'].includes(e.key)) return;
  e.preventDefault();
  const rows = [...picker.querySelectorAll('button:enabled')];
  const index = rows.indexOf(document.activeElement);
  const next = {Home:0, End:rows.length-1, ArrowUp:index-1, ArrowDown:index+1}[e.key];
  rows[(next+rows.length)%rows.length].focus();
};
$('destination').onkeydown = e => {
  if (!['ArrowLeft','ArrowRight'].includes(e.key) && !(e.key === 'ArrowDown' && e.target === $('computer'))) return;
  e.preventDefault();
  const button = $(e.key === 'ArrowLeft' ? 'local' : 'computer');
  button.focus();
  if (button === $('computer') && picker.hidden) openPicker();
};

const divider = $('divider');
const defaultLayout = () => $('skin').value === 'cloud' ? 'full' : 'split';
let voiceLayout, drag, dragged;
function setLayout(mode) {
  if (capture || drag) return;
  const reading = mode === 'text';
  const previous = phone.dataset.layout;
  if (!reading) voiceLayout = mode;
  hideThumb();
  scrollIntent = false;
  phone.dataset.layout = $('layout').value = mode;
  $('voice').hidden = $('again').disabled = reading;
  $('reading').setAttribute('aria-pressed', reading);
  $('reading').title = reading ? '返回语音' : '纯文本';
  $('reading').setAttribute('aria-label', $('reading').title);
  $('reading').querySelector('use').setAttribute('href', reading ? (voiceLayout === 'split' ? '#split' : '#voiceView') : '#paper');
  divider.title = mode === 'split' ? '上拖全屏语音，下拖纯文本' : (reading ? '返回半屏语音' : '下拉展开文稿');
  divider.setAttribute('aria-label', (mode === 'split' ? '全屏语音' : '半屏语音') + '，' + divider.title);
  if (previous === 'full') text.scrollTop = mode === 'split' && drafts[dest].length > base.length ? text.scrollHeight : 0;
  text.onscroll();
  syncControls();
  if (reading) dismissIntro();
  else firstLook();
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

$('skin').value = theme;
$('side').value = (params.get('side') || (theme === 'rose' ? 'left' : 'right')) === 'right' ? 'right' : 'left';
$('still').checked = matchMedia('(prefers-reduced-motion:reduce)').matches;
$('skin').onchange = () => {
  applyView();
  setLayout(defaultLayout());
  introduce();
};
$('side').onchange = $('still').onchange = applyView;
$('layout').onchange = () => setLayout($('layout').value);
$('effect').onchange = applyEffect;
$('interaction').onchange = () => { gestureFeedback('configure'); syncControls(); };
for (const [group,input] of Object.entries(switches)) {
  for (const el of $(group).children) el.onclick = () => {
    if (drag || capture || $(input).value === el.dataset.value) return;
    $(input).value = el.dataset.value;
    $(input).onchange();
  };
}
voiceLayout = defaultLayout();
for (const id of ['effect','layout']) {
  if ([...$(id).options].some(o => o.value === params.get(id))) $(id).value = params.get(id);
  else if (id === 'layout') $('layout').value = voiceLayout;
}
applyView();
applyEffect();
ready();
setLayout($('layout').value);
showDraft();
$('again').onclick = () => introduce(remind);
$('replay').onclick = () => {
  closeDrawer();
  if ($('voice').hidden) $('reading').click();
  introduce(remind);
};
// Once per page load, when the mic first becomes visible. Reloading starts a new visit.
function firstLook() {
  if (!firstLookPending || document.hidden || $('voice').hidden || launcher || capture || blocked()) return;
  firstLookPending = false;
  introduce(remind, 1000);
}

// Keep the close control and section switches outside the scrolling page.
function tab(index) {
  gestureFeedback('silence');
  if (index === 1) showConnections();
  Array.from($('tabs').children).forEach((el,i) => {
    el.setAttribute('aria-pressed', i === index);
    $('panels').children[i].hidden = i !== index;
  });
  $('panels').scrollTop = 0;
}
Array.from($('tabs').children).forEach((el,i) => { el.onclick = () => tab(i); });
function openDrawer(index = 0, source = $('settings')) {
  if (capture || drag) return;
  closePicker(false);
  dismissIntro();
  launcher = source;
  tab(index);
  $('home').inert = document.querySelector('.studio').inert = true;
  $('overlay').hidden = false;
  $('exit').focus({preventScroll:true});
}
function closeDrawer() {
  gestureFeedback('silence');
  $('overlay').hidden = true;
  $('home').inert = document.querySelector('.studio').inert = false;
  launcher.focus({preventScroll:true});
  launcher = null;
  firstLook();
}
$('settings').onclick = () => openDrawer();
$('exit').onclick = closeDrawer;
$('overlay').onclick = e => { if (e.target === $('overlay')) closeDrawer(); };

// Editing a paired computer never selects it as the next destination.
const editing = () => computers[$('editComputer').selectedIndex];
function showDeviceSettings() {
  const device = editing();
  $('computerMode').value = device.mode;
  $('offline').checked = device.offline;
  $('connectionInfo').textContent = '下一段去向  ·  ' + (dest === 'local' ? '本地文稿' :
    computer.name + ' · ' + modeName(computer) + (blocked() ? '（离线）' : ''));
}
function showConnections() {
  $('pairing').hidden = true;
  $('knownComputers').hidden = false;
  $('editComputer').replaceChildren(...computers.map(d => new Option(d.name,d.id)));
  $('deviceOptions').hidden = !computers.length;
  if (!computers.length) {
    $('connectionInfo').textContent = '暂无配对，下一段留在本地。';
    return;
  }
  if (computer) $('editComputer').value = computer.id;
  showDeviceSettings();
}
$('editComputer').onchange = showDeviceSettings;
$('computerMode').onchange = $('offline').onchange = () => {
  const device = editing();
  device.mode = $('computerMode').value;
  device.offline = $('offline').checked;
  if (device === computer) chooseDestination(dest === 'local' ? dest : device.mode);
  showDeviceSettings();
};
$('manageComputers').onclick = () => openDrawer(1, $('computer'));
let pairFromList;
$('pairComputer').onclick = () => { openDrawer(1, $('computer')); startPairing(true); };
$('findComputer').onclick = () => startPairing(false);
function startPairing(fromList) {
  pairFromList = fromList;
  $('knownComputers').hidden = $('codeForm').hidden = true;
  $('pairing').hidden = false;
  $('codeError').textContent = $('pairCode').value = '';
  $('panels').scrollTop = 0;
  const paired = computers.some(d => d.id === 'study');
  $('nearby').hidden = paired;
  $('pairing').querySelector('p').textContent = paired ? '附近的模拟电脑都已配对。' : '模拟配对，当前去向不变。';
  (paired ? $('cancelPair') : $('nearby').querySelector('button')).focus();
}
$('nearby').querySelector('button').onclick = () => {
  $('codeForm').hidden = false;
  $('pairCode').focus();
};
$('cancelPair').onclick = () => {
  if (pairFromList) {
    closeDrawer();
    openPicker();
  } else {
    showConnections();
    $('findComputer').focus();
  }
};
$('pairCode').oninput = () => { $('codeError').textContent = ''; };
$('codeForm').onsubmit = e => {
  e.preventDefault();
  if ($('pairCode').value !== $('codeHint').querySelector('b').textContent) {
    $('codeError').textContent = '配对码有误，请按演示码重试。';
    $('pairCode').focus();
    $('pairCode').select();
    return;
  }
  if (computers.some(d => d.id === 'study')) return;
  const added = available.find(device => device.id === 'study');
  computers.push(added);
  closeDrawer();
  openPicker(added);
};

document.addEventListener('keydown', e => {
  if (e.repeat && ['Enter',' '].includes(e.key) && e.target.closest('.player button,#hold,#tap,#destination,#devicePicker')) {
    e.preventDefault();
    return;
  }
  if (e.key === 'Escape') {
    if (!picker.hidden) closePicker();
    else if (drag) endDrag();
    else if (launcher) closeDrawer();
    else if (capture) finish(true);
    else if ($('voice').hidden) $('reading').click();
  }
  if (!launcher || e.key !== 'Tab') return;
  const controls = [...$('dialog').querySelectorAll('button,select,input,a')].filter(el => !el.disabled && el.getClientRects().length);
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
  if (c.format !== format) {
    c.format = format;
    feedback();
    gestureFeedback('move',format);
  }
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
  if (capture || launcher || drag || !picker.hidden || $('voice').hidden) return;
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
  for (const id of ['settings','local','computer','divider','summary','reading']) $(id).disabled = true;
  $('tap').disabled = Boolean(e);
  $('tap').removeAttribute('aria-label');
  if (!e) {
    $('glyph').setAttribute('href','#stop');
    $('hold').setAttribute('aria-label','停止');
  }
  feedback();
  tick();
  gestureFeedback('start');
}
function finish(cancel) {
  if (!capture) return;
  const {format,phrase,timer} = capture;
  const cancelled = cancel || format === 'cancel';
  gestureFeedback(cancelled ? 'silence' : 'release');
  capture = null;
  clearInterval(timer);
  phone.classList.remove('live','held','picked','cancelling','quiet');
  document.querySelector('.studio').inert = false;
  hint('result', 2000);
  document.querySelectorAll('.chosen,.lit').forEach(el => el.classList.remove('chosen','lit'));
  for (const id of ['settings','local','computer','divider','summary','reading','tap']) $(id).disabled = false;
  $('glyph').setAttribute('href','#mic');
  $('hold').setAttribute('aria-label','按住说话');
  $('state').textContent = '轻点录音';
  $('tap').setAttribute('aria-label','轻点模拟录音');
  $('cue').textContent = '';
  $('caption').textContent = '';
  if (cancelled) {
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
function interrupt() {
  closePicker(false);
  endDrag();
  if (capture) finish(true);
  else gestureFeedback('silence');
}
window.addEventListener('blur', interrupt);
window.addEventListener('pagehide', interrupt);
document.addEventListener('visibilitychange', () => {
  phone.classList.toggle('background', document.hidden);
  if (document.hidden) {
    dismissIntro();
    interrupt();
  } else firstLook();
});

// The optional scripts run after this one. Neither a missing instrument nor an
// incompatible feedback method should interrupt a gesture or its receipt.
document.addEventListener('DOMContentLoaded', () => {
  try {
    interaction = createInteractionFeedback($('interaction'), document.querySelectorAll('.player'));
  } catch (error) { disableFeedback(error); }
});
function gestureFeedback(method, format) {
  try { interaction?.[method](format); }
  catch (error) { disableFeedback(error); }
}
function disableFeedback(error) {
  console.warn('手势反馈不可用', error);
  interaction = null;
  $('interaction').value = 'off';
  $('interaction').disabled = true;
  for (const button of $('feedbackModes').children) button.disabled = true;
  for (const player of document.querySelectorAll('.player')) {
    for (const control of player.querySelectorAll('.piece,.actions')) control.hidden = true;
    player.querySelector('small').textContent = '手势反馈暂不可用，可继续模拟听写。';
  }
  syncControls();
}
