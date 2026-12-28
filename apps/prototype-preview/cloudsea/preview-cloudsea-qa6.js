'use strict';
// Offline design study. Computer deliveries are simulated and never shown as drafts.
const $ = id => document.getElementById(id);
const phone = $('phone');
const params = new URLSearchParams(location.search);
// Feedback audio is playback only. This page has no microphone input.
// Reloading this tab can restore display preferences, never a draft, recording or destination.
// A freshly opened link always uses its own parameters. file:// storage can be unavailable.
const preferenceKey = 'yulian.preview.ui:' + location.pathname;
function restoredView() {
  try {
    if (performance.getEntriesByType('navigation')[0]?.type !== 'reload') return {};
    const saved = JSON.parse(sessionStorage.getItem(preferenceKey));
    return saved?.search === location.search ? saved : {};
  } catch { return {}; }
}
const restored = restoredView();
function rememberView() {
  try {
    sessionStorage.setItem(preferenceKey, JSON.stringify({search:location.search, theme:$('skin').value,
      layout:$('layout').value, voiceLayout, effect:$('effect').value, feedback:$('interaction').value}));
  } catch { /* The current page still works with storage disabled. */ }
}
const requestedFeedback = restored.feedback ?? params.get('feedback');
// The retired water-drop study used a separate renderer. Old links now select V3 glass A.
const feedbackMode = requestedFeedback === 'waterglass-soft' ? 'waterglass' : requestedFeedback;
$('interaction').value = ['meow','off','haptic','waterglass'].includes(feedbackMode) ? feedbackMode : 'piano';
let interaction;
const requestedTheme = restored.theme ?? params.get('theme');
const theme = ['rose','aurora'].includes(requestedTheme) ? requestedTheme : 'cloud';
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
const localDraft = base.map(text => ({text}));
function pairedDevice(id, name, address) {
  return {id, name, address, offline:false, received:[]};
}
const study = {id:'study', name:'书房电脑', address:'192.168.1.103:8088'};
const computers = [
  pairedDevice('desk','测试电脑','192.168.1.101:8088'),
  pairedDevice('laptop','随行电脑','192.168.1.102:8088')
].slice(0, params.get('paired') === '0' ? 0 : params.get('paired') === '1' ? 1 : 2);
let manualDeviceId = 0;
let computer; // Retained when the user returns to the local draft.
const phrases = emptyStart ? ['明早六点，去山顶看日出。', '带上相机和三脚架。', '等第一缕阳光照亮云海。'] :
  ['回来的路上，去花店买一束玫瑰。', '如果天气好，就在海边多住一天。', '还想去看看清晨的潮汐。'];
const names = {plain:'普通文字', h1:'一级标题 H1', h2:'二级标题 H2', h3:'三级标题 H3', h4:'四级标题 H4',
  cancel:'取消', list:'无序列表', todo:'待办列表', quote:'引用', bold:'加粗', nl:'换行', nn:'双换行'};
const releaseActions = {cancel:'松手取消，滑回中心继续', list:'松手添加列表项', todo:'松手添加待办',
  quote:'松手设为引用', bold:'松手加粗', nl:'松手换行', nn:'松手换两行'};
let dest = 'local';
let capture = null;
let launcher = null;
let hintTimer;
let firstLookPending = true;

// Only one timed voice hint. A new press supersedes the intro or the last receipt.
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
  const sample = new URLSearchParams({theme:$('skin').value,
    layout:$('layout').value, effect:$('effect').value, feedback:$('interaction').value});
  if (['0','1'].includes(params.get('paired'))) sample.set('paired',params.get('paired'));
  if (emptyStart) {
    sample.set('sample','long');
    if ($('layout').value === 'full') sample.set('layout','split');
  }
  $('sample').textContent = emptyStart ? '试读长稿' : '返回空稿';
  $('sample').href = '?' + sample;
  rememberView();
}
function applyView() {
  const theme = $('skin').value;
  phone.classList.toggle('cloud', theme === 'cloud');
  phone.classList.toggle('aurora', theme === 'aurora');
  // Skin changes affect the artwork only. Keep the toolbar, rail and active tray intact.
  const noSparks = theme !== 'cloud';
  $('effect').disabled = noSparks;
  for (const button of $('effects').children) button.disabled = noSparks;
  $('effects').setAttribute('aria-disabled', String(noSparks));
  $('effects').title = $('effect').parentElement.title = noSparks ? '球内光效仅适用于云海晨光' : '';
  phone.classList.toggle('still', $('still').checked);
  $('name').textContent = $('skin').selectedOptions[0].textContent;
  document.title = '语链交互预览 · ' + $('name').textContent + ' · QA 6';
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
const draftTitle = $('draft').querySelector('h1');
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
  const entries = localDraft;
  const empty = !entries.length;
  $('draft').classList.toggle('empty', empty);
  $('summary').hidden = empty;
  $('summary').firstElementChild.textContent = entries.slice(-2).map(p => p.text.trimEnd()).join('\n');
  if (emptyStart) draftTitle.textContent = '日出计划';
  scrollIntent = false;
  hideThumb();
  text.replaceChildren(draftTitle,...entries.map(({text,format}) => {
    const p = document.createElement('p');
    p.textContent = text;
    if (format) p.className = format;
    return p;
  }));
  text.scrollTop = entries.length > base.length ? text.scrollHeight : 0;
  text.onscroll();
}
function blocked() { return dest !== 'local' && computer.offline; }
function deviceIndex(device) {
  const sameName = computers.filter(item => item.name === device.name);
  return sameName.length > 1 ? sameName.indexOf(device) + 1 : 0;
}
function deviceLabel(device) {
  const index = deviceIndex(device);
  return device.name + (index ? ' ' + index : '');
}
function deliveryAction() { return dest === 'local' ? '写入本地文稿' : '发送到' + deviceLabel(computer); }
function quickComputer() {
  if (dest !== 'local') return;
  // Only a first visit may use list order. Never substitute for a remembered receiver.
  const candidate = computer ?? computers.find(device => !device.offline);
  if (candidate && computers.includes(candidate) && !candidate.offline) return candidate;
}
function updateIdleVoice() {
  const local = dest === 'local';
  $('state').textContent = local ? '轻点模拟录音' : blocked() ? deviceLabel(computer) + '离线' : '发往' + deviceLabel(computer);
  $('tap').setAttribute('aria-describedby', local ? 'simulationNotice' : 'simulationNotice state');
  $('hold').setAttribute('aria-describedby', local ? 'simulationNotice gestures' : 'simulationNotice gestures state');
}
function ready() {
  hint(blocked() ? 'error' : '');
  const local = dest === 'local';
  const button = $('computer');
  const shortcut = quickComputer();
  phone.dataset.destination = dest;
  if (!$('previewRail').hidden) drawRail();
  $('local').setAttribute('aria-pressed', local);
  button.setAttribute('aria-pressed', !local);
  button.classList.toggle('offline', blocked());
  const label = local ? (shortcut ? '切换到' + deviceLabel(shortcut) : '选择或配对电脑') :
    deviceLabel(computer) + (computer.offline ? '（离线）' : '');
  button.title = !local ? label + '，点按查看电脑列表' : label;
  button.setAttribute('aria-label', label);
  if (shortcut && computers.length > 1) button.setAttribute('aria-description','也可从展开的电脑列表换机');
  else button.removeAttribute('aria-description');
  updateIdleVoice();
  $('choice').textContent = blocked() ? deviceLabel(computer) + '离线' : local ? '按住说话' : '下一段发往' + deviceLabel(computer);
  $('outcome').textContent = blocked() ? '请检查电脑连接或切换到本地文稿' :
    (local ? '松手写入本地文稿' : '按住说话') + '　·　上滑取消';
}
function chooseDestination(next, device = computer) {
  if (capture || drag) return;
  if (dest === next && device === computer) return ready();
  computer = device;
  dest = next;
  ready();
  if ($('voice').hidden && (dest !== 'local' || !localDraft.length)) setLayout(voiceLayout);
}

const picker = $('devicePicker');
const deviceList = $('deviceList');
let pickerTimer, timedPicker = false;
function schedulePickerClose() {
  clearTimeout(pickerTimer);
  if (timedPicker) pickerTimer = setTimeout(closePicker, 5000);
}
function setPickerExpanded(open) {
  timedPicker = false;
  clearTimeout(pickerTimer);
  picker.hidden = !open;
  $('computer').setAttribute('aria-expanded', String(open));
}
function closePicker(restore = true) {
  if (picker.hidden) return;
  setPickerExpanded(false);
  if (restore) $('computer').focus({preventScroll:true});
}
function openPicker(autoClose = false) {
  if (capture || drag || launcher) return;
  dismissIntro();
  const route = dest === 'local' ? '本地文稿' : deviceLabel(computer);
  const unavailable = dest === 'local' && computer?.offline ? '上次选择的' + deviceLabel(computer) + '离线。' : '';
  picker.setAttribute('aria-description', '当前去向为' + route + '，点选后切换。' + unavailable);
  $('deviceNotice').textContent = computers.length ? '' : '暂无已配对电脑';
  deviceList.replaceChildren(...computers.map(device => {
    const row = $('deviceItem').content.firstElementChild.cloneNode(true);
    row.dataset.device = device.id;
    row.setAttribute('aria-pressed', device === computer && dest !== 'local');
    row.disabled = device.offline;
    row.querySelector('b').textContent = device.name;
    const index = deviceIndex(device);
    const badge = row.querySelector('.deviceIndex');
    badge.hidden = !index;
    badge.textContent = index || '';
    const detail = (device.offline ? '离线' : '在线') + (index ? '，' + device.address : '');
    row.setAttribute('aria-description', detail);
    row.title = deviceLabel(device) + ' · ' + detail;
    row.onclick = () => {
      chooseDestination('computer', device);
      closePicker();
    };
    return row;
  }));
  setPickerExpanded(true);
  $('draft').style.setProperty('--picker-cut', (picker.offsetHeight + 14) + 'px');
  deviceList.scrollTop = 0;
  const preferred = computer?.offline ? $('manageComputers') :
    picker.querySelector('[data-device="'+computer?.id+'"]:enabled');
  (preferred || picker.querySelector('button:enabled')).focus();
  timedPicker = autoClose && dest === 'computer' && !blocked();
  schedulePickerClose();
}
// Let people finish pointing or scrolling. Keyboard navigation has no deadline.
picker.onpointerenter = () => clearTimeout(pickerTimer);
picker.onpointerleave = schedulePickerClose;
$('local').onclick = () => { closePicker(false); chooseDestination('local'); };
$('computer').onclick = e => {
  if (!picker.hidden) return closePicker();
  const shortcut = quickComputer();
  if (shortcut) {
    chooseDestination('computer', shortcut);
    if (computers.length === 1) return;
  }
  openPicker(e.detail > 0);
};
function outsidePicker(e) {
  if (!picker.hidden && !picker.contains(e.target) && !e.target.closest('#computer')) closePicker(false);
}
document.addEventListener('focusin', outsidePicker);
document.addEventListener('pointerdown', outsidePicker);
picker.onkeydown = e => {
  timedPicker = false;
  clearTimeout(pickerTimer);
  if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key)) return;
  e.preventDefault();
  const rows = [...picker.querySelectorAll('button:enabled')];
  const index = rows.indexOf(document.activeElement);
  const next = {Home:0, End:rows.length-1, ArrowUp:index-1, ArrowLeft:index-1, ArrowDown:index+1, ArrowRight:index+1}[e.key];
  rows[(next+rows.length)%rows.length].focus();
};
$('destination').onkeydown = e => {
  if (!['ArrowLeft','ArrowRight'].includes(e.key) &&
      !(e.key === 'ArrowDown' && e.target.id === 'computer')) return;
  e.preventDefault();
  const button = e.key === 'ArrowDown' ? e.target : $(e.key === 'ArrowLeft' ? 'local' : 'computer');
  button.focus();
  if (button !== $('local') && picker.hidden) openPicker();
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
$('still').checked = matchMedia('(prefers-reduced-motion:reduce)').matches;
$('skin').onchange = $('still').onchange = applyView;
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
for (const id of ['effect','layout']) {
  const requested = restored[id] ?? params.get(id);
  if ([...$(id).options].some(o => o.value === requested)) $(id).value = requested;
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
function openDrawer(source = $('settings')) {
  if (capture || drag) return;
  closePicker(false);
  dismissIntro();
  launcher = source;
  tab(0);
  $('home').inert = document.querySelector('.studio').inert = true;
  $('overlay').hidden = false;
  $('exit').focus({preventScroll:true});
}
function closeDrawer() {
  gestureFeedback('silence');
  hideConnectionForm();
  $('overlay').hidden = true;
  $('home').inert = document.querySelector('.studio').inert = false;
  launcher.focus({preventScroll:true});
  launcher = null;
  firstLook();
}
$('settings').onclick = () => openDrawer();
$('exit').onclick = closeDrawer;
$('overlay').onclick = e => { if (e.target === $('overlay')) closeDrawer(); };

// Both connection entrances share one form and list. Discovery is always simulated.
let connectionForm;
function item(tag, className, content) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (content) el.textContent = content;
  return el;
}
function connectionIcon(name) {
  const svg = document.createElementNS(svgNS, 'svg');
  const use = document.createElementNS(svgNS, 'use');
  svg.setAttribute('aria-hidden','true');
  use.setAttribute('href','#'+name);
  svg.append(use);
  return svg;
}
function updateConnections() {
  const online = computers.filter(device => !device.offline).length;
  $('configuredCount').textContent = computers.length + ' 台 · ' + online + ' 台在线';
  $('refreshComputers').hidden = !computers.length;
  $('connectionInfo').textContent = '下一段去向 · ' + (dest === 'local' ? '本地文稿' :
    computer.name + (blocked() ? '（离线）' : ''));
}
function renderConfiguredComputers() {
  updateConnections();
  $('configuredComputers').replaceChildren(...(computers.length ? computers.map(device => {
    const row = item('div','configuredRow');
    row.dataset.device = device.id;
    const selected = dest !== 'local' && device === computer;
    row.classList.toggle('currentComputer', selected);
    const target = item('button','configuredTarget');
    target.type = 'button';
    target.disabled = device.offline;
    target.setAttribute('aria-pressed', selected);
    target.setAttribute('aria-description', device.offline ? '离线' : '在线');
    const summary = item('span','configuredSummary');
    summary.append(item('strong','',device.name), item('span','deviceAddress',device.address));
    const icon = connectionIcon('screen');
    if (device.offline) {
      const slash = document.createElementNS(svgNS, 'path');
      slash.setAttribute('d','M3 3l18 18');
      icon.append(slash);
    }
    target.append(icon, summary);
    target.onclick = () => {
      chooseDestination('computer', device);
      $('connectionStatus').textContent = '';
      renderConfiguredComputers();
      currentDeviceControl(device, '.configuredTarget')?.focus({preventScroll:true});
    };
    const edit = item('button','configuredEdit');
    edit.type = 'button';
    edit.title = '编辑 ' + device.name;
    edit.setAttribute('aria-label',edit.title);
    edit.setAttribute('aria-controls','codeForm');
    edit.setAttribute('aria-expanded',connectionForm?.device === device);
    edit.append(connectionIcon('pencil'));
    edit.onclick = () => showConnectionForm(edit, device);
    row.append(target, edit);
    return row;
  }) : [item('p','connectionEmpty','暂无电脑，可查找电脑或手动添加，也可继续使用本地文稿。')]));
}
function currentDeviceControl(device, selector) {
  return $('configuredComputers').querySelector('[data-device="'+ device.id +'"] ' + selector);
}
function markEditing(device) {
  for (const row of $('configuredComputers').children) {
    row.querySelector('.configuredEdit')?.setAttribute('aria-expanded', row.dataset.device === device?.id);
  }
}
function hideConnectionForm() {
  connectionForm = null;
  $('codeForm').hidden = true;
  markEditing();
}
function showConnections() {
  hideConnectionForm();
  $('connectionStatus').textContent = '';
  renderConfiguredComputers();
}
function openConnectionSheet() {
  if (capture || drag || launcher) return;
  closePicker(false);
  dismissIntro();
  gestureFeedback('silence');
  launcher = $('manageComputers');
  $('home').inert = document.querySelector('.studio').inert = true;
  $('connectionSlot').append($('connections'));
  showConnections();
  $('connectionOverlay').hidden = false;
  $('connectionSlot').scrollTop = 0;
  $('closeConnection').focus({preventScroll:true});
}
function closeConnectionSheet() {
  closeScan(false);
  hideConnectionForm();
  $('connectionOverlay').hidden = true;
  $('connectionPane').append($('connections'));
  $('home').inert = document.querySelector('.studio').inert = false;
  const source = launcher;
  launcher = null;
  if (source === $('manageComputers')) openPicker();
  (source.isConnected ? source : $('more')).focus({preventScroll:true});
}
$('manageComputers').onclick = openConnectionSheet;
$('closeConnection').onclick = closeConnectionSheet;
$('refreshComputers').onclick = () => {
  renderConfiguredComputers();
  const online = computers.filter(device => !device.offline).length;
  $('connectionStatus').textContent = '模拟状态已刷新 · ' + online + ' 台在线，' + (computers.length-online) + ' 台离线';
};

const connectionSurface = () => $('connectionOverlay').hidden ? $('overlay') : $('connectionOverlay');
function closeScan(restore = true) {
  if ($('scanOverlay').hidden) return;
  $('scanOverlay').hidden = true;
  connectionSurface().inert = false;
  if (restore) $('findComputer').focus();
}
function openScan() {
  const rescanning = !$('scanOverlay').hidden;
  const paired = computers.some(device => device.id === study.id || addressHost(device.address) === addressHost(study.address));
  const row = item('button','scanCandidate');
  row.type = 'button';
  row.dataset.device = study.id;
  row.disabled = paired;
  const details = item('span','scanDetails');
  details.append(item('strong','',study.name), item('small','',study.address));
  row.append(details, item('span','scanSelect',paired ? '已配置' : '选择'));
  row.onclick = () => {
    closeScan(false);
    showConnectionForm($('findComputer'), null, study);
  };
  $('nearby').replaceChildren(row);
  $('scanCount').textContent = (rescanning ? '已重新查找 · ' : '') + '模拟发现 1 台';
  connectionSurface().inert = true;
  $('scanOverlay').hidden = false;
  $(rescanning ? 'rescan' : 'closeScan').focus({preventScroll:true});
}
$('findComputer').onclick = $('rescan').onclick = openScan;
$('closeScan').onclick = () => closeScan();
$('manualComputer').onclick = () => showConnectionForm($('manualComputer'));
$('scanManual').onclick = () => { closeScan(false); showConnectionForm($('findComputer')); };
for (const [id, close] of [['scanOverlay',closeScan],['connectionOverlay',closeConnectionSheet]]) {
  const overlay = $(id);
  let backdropPressed = false;
  overlay.onpointerdown = e => { backdropPressed = e.target === overlay; };
  overlay.onclick = e => { if (backdropPressed && e.target === overlay) close(); };
}

function showConnectionForm(source, device = null, candidate = null) {
  connectionForm = {source, device, candidate};
  $('deviceFormTitle').textContent = device ? '编辑电脑' : '新增电脑';
  $('saveComputer').textContent = device ? '保存修改' : '配对';
  $('deviceAddress').value = (device || candidate)?.address ?? '';
  $('deviceName').value = (device || candidate)?.name ?? '';
  $('deviceName').hidden = $('deviceNameLabel').hidden = Boolean(candidate);
  $('discoveredName').hidden = $('discoveredNameLabel').hidden = !candidate;
  $('discoveredName').textContent = candidate?.name ?? '';
  $('pairCode').value = $('codeError').textContent = $('connectionStatus').textContent = '';
  clearConnectionError();
  $('pairFields').hidden = $('codeHint').hidden = Boolean(device);
  $('deviceOptions').hidden = !device;
  $('offline').checked = Boolean(device?.offline);
  markEditing(device);
  $('codeForm').hidden = false;
  $('codeForm').scrollIntoView({block:'nearest'});
  $(candidate ? 'pairCode' : 'deviceAddress').focus();
}
function cancelConnectionForm() {
  const {source, device} = connectionForm;
  hideConnectionForm();
  (device ? currentDeviceControl(device, '.configuredEdit') : source)?.focus();
}
$('cancelPair').onclick = cancelConnectionForm;
function clearConnectionError() {
  $('codeError').textContent = '';
  for (const id of ['deviceAddress','deviceName','pairCode']) $(id).removeAttribute('aria-invalid');
}
$('codeForm').oninput = clearConnectionError;
function connectionError(id, message) {
  clearConnectionError();
  $(id).setAttribute('aria-invalid','true');
  $('codeError').textContent = message;
  $(id).focus();
}
function addressHost(address) { return address.split(':')[0]; }
function enteredAddress() {
  const value = $('deviceAddress').value.trim().toLowerCase();
  const match = /^([a-z\d-]+(?:\.[a-z\d-]+)*):(\d{1,5})$/.exec(value);
  const port = Number(match?.[2]);
  if (!match || port < 1 || port > 65535 ||
      (/^[\d.]+$/.test(match[1]) && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(match[1])) ||
      (/^[\d.]+$/.test(match[1]) && match[1].split('.').some(part => Number(part) > 255))) {
    connectionError('deviceAddress','请输入有效的主机名或 IPv4 地址及端口。');
    return;
  }
  const host = /^[\d.]+$/.test(match[1]) ? match[1].split('.').map(Number).join('.') : match[1];
  const address = host + ':' + port;
  if (computers.some(device => device !== connectionForm.device && addressHost(device.address) === host)) {
    connectionError('deviceAddress','该地址已配置，请编辑原电脑。');
    return;
  }
  return address;
}
$('checkComputerAddress').onclick = () => {
  if (enteredAddress()) {
    clearConnectionError();
    $('codeError').textContent = '地址格式有效。预览未实际连接。';
  }
};
$('codeForm').onsubmit = e => {
  e.preventDefault();
  const address = enteredAddress();
  if (!address) return;
  const {device, candidate} = connectionForm;
  const name = (candidate?.name ?? $('deviceName').value).trim();
  if (!name) return connectionError('deviceName','请输入电脑名称。');
  if (!device && $('pairCode').value !== $('codeHint').querySelector('b').textContent) {
    connectionError('pairCode','配对码有误，请按演示码重试。');
    $('pairCode').select();
    return;
  }
  const existingStudy = computers.some(computer => computer.id === study.id);
  const isStudy = !existingStudy && (candidate === study || address === study.address);
  const saved = device || pairedDevice(isStudy ? study.id : 'manual-' + (++manualDeviceId), name, address);
  if (device) {
    Object.assign(device, {name, address, offline:$('offline').checked});
  } else computers.push(saved);
  ready();
  hideConnectionForm();
  renderConfiguredComputers();
  $('connectionStatus').textContent = (device ? '已保存 ' : '已配对 ') + saved.name + ' · 模拟';
  currentDeviceControl(saved, '.configuredEdit').focus();
};

document.addEventListener('keydown', e => {
  if (e.repeat && ['Enter',' '].includes(e.key) && e.target.closest('.player button,#hold,#tap,#tools,#morePanel,#destination,#devicePicker,.connectionOverlay button,#connections button')) {
    e.preventDefault();
    return;
  }
  if (e.key === 'Escape') {
    if (!$('scanOverlay').hidden) closeScan();
    else if (connectionForm && !$('codeForm').closest('[hidden]')) cancelConnectionForm();
    else if (!$('connectionOverlay').hidden) closeConnectionSheet();
    else if (!picker.hidden) closePicker();
    else if (drag) endDrag();
    else if (launcher) closeDrawer();
    else if (capture) finish(true);
    else if ($('voice').hidden) $('reading').click();
  }
  if (!launcher || e.key !== 'Tab') return;
  const dialog = !$('scanOverlay').hidden ? $('scanSheet') : !$('connectionOverlay').hidden ? $('connectionSheet') : $('dialog');
  const controls = [...dialog.querySelectorAll('button,select,input,a')].filter(el => !el.disabled && el.getClientRects().length);
  const first = controls[0], last = controls.at(-1);
  if (e.shiftKey ? document.activeElement === first : document.activeElement === last) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }
});

// Keep the eight directions and hysteresis. Freeze the visible tier boundaries
// before the hold changes the guides. A start near an edge still needs a far tier.
function tierLimits(e) {
  const stage = $('stage').getBoundingClientRect();
  const home = $('home').getBoundingClientRect();
  const centerX = stage.left + stage.width / 2, centerY = stage.top + stage.height / 2;
  function distance(key) {
    const r = document.querySelector('.guide[data-key="' + key + '"]').getBoundingClientRect();
    return Math.hypot(r.left + r.width / 2 - centerX, r.top + r.height / 2 - centerY);
  }
  const boundary = (near, far, room) =>
    Math.max(56, Math.min((distance(near) + distance(far)) / 2, room - 8));
  return {
    0: boundary('h3', 'h4', home.right - e.clientX),
    2: boundary('nl', 'nn', home.bottom - e.clientY),
    4: boundary('h2', 'h1', e.clientX - home.left)
  };
}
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
  if (r < (c.sector === null ? 28 : 23)) sector = null;
  const retreat = c.sector === sector && c.far ? 8 : 0;
  c.far = Boolean(far[sector]) && r >= c.limits[sector] - retreat;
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
    $('choice').textContent = (pointer === null ? '点「停止」' : '松手') + deliveryAction();
    $('outcome').textContent = pointer === null ? '' : '滑动选格式　·　上滑取消';
  } else {
    $('choice').textContent = releaseActions[format] || '松手设为' + names[format];
    $('outcome').textContent = '';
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
  const value = (capture.pointer === null ? '停止' : '模拟听写') + '　' + clock;
  if ($('state').textContent !== value) $('state').textContent = value;
  const text = capture.phrase.slice(0,1+Math.floor(ms/220));
  // The preview has no audio input. Ease back at punctuation and after speech.
  phone.classList.toggle('quiet', /[，。]/.test(text.at(-1)));
  if ($('caption').textContent !== text) $('caption').textContent = text;
}
function begin(e, sounded = false) {
  if (capture || launcher || drag || $('voice').hidden) return;
  closePicker(false);
  if (blocked()) { ready(); return; }
  if (e) $('hold').setPointerCapture(e.pointerId);
  // Dismiss the device popover for this and subsequent turns, without changing the receiver.
  setRailExpanded(false);
  const limits = e ? tierLimits(e) : null;
  const receiver = dest === 'local' ? null : computer;
  const count = receiver ? receiver.received.length : localDraft.length - base.length;
  capture = {pointer:e?.pointerId ?? null, x:e?.clientX, y:e?.clientY, start:performance.now(),
    limits, format:'plain', sector:null,
    receiver, phrase:phrases[count%phrases.length], timer:setInterval(tick,100)};
  if (!sounded) gestureFeedback('start');
  phone.classList.add('live');
  phone.classList.toggle('held', !!e);
  hint('guide', 2000);
  document.querySelector('.studio').inert = true;
  for (const id of ['settings','local','computer','divider','summary','more','reading']) $(id).disabled = true;
  $('tap').disabled = Boolean(e);
  $('tap').removeAttribute('aria-label');
  $('tap').setAttribute('aria-describedby','simulationNotice');
  $('hold').setAttribute('aria-describedby','simulationNotice gestures');
  if (!e) {
    $('glyph').setAttribute('href','#stop');
    $('hold').setAttribute('aria-label','停止');
  }
  feedback();
  tick();
}
function finish(cancel) {
  if (!capture) return;
  const {format,phrase,timer,receiver} = capture;
  const cancelled = cancel || format === 'cancel';
  capture = null;
  clearInterval(timer);
  phone.classList.remove('live','held','picked','cancelling','quiet');
  gestureFeedback(cancelled ? 'silence' : 'release');
  document.querySelector('.studio').inert = false;
  hint('result', 2000);
  document.querySelectorAll('.chosen,.lit').forEach(el => el.classList.remove('chosen','lit'));
  for (const id of ['settings','local','computer','divider','summary','more','reading','tap']) $(id).disabled = false;
  $('glyph').setAttribute('href','#mic');
  $('hold').setAttribute('aria-label','按住说话');
  updateIdleVoice();
  $('tap').setAttribute('aria-label','轻点模拟录音');
  $('cue').textContent = '';
  $('caption').textContent = '';
  if (cancelled) {
    $('choice').textContent = '已取消';
    $('outcome').textContent = '';
    return;
  }
  const prefix = {list:'• ',todo:'☐ '}[format] || '';
  const suffix = {nl:'\n',nn:'\n\n'}[format] || '';
  const segment = {text:prefix + phrase + suffix,format};
  if (receiver) {
    receiver.received.push(segment);
    $('choice').textContent = '已模拟发送到' + deviceLabel(receiver);
  } else {
    localDraft.push(segment);
    showDraft();
    $('choice').textContent = '已写入本地文稿';
  }
  $('outcome').textContent = '';
}
// The tray starts on pointerdown. The separate tap-to-toggle button commits on click,
// so give a meow press its immediate cue without firing again on the ensuing click.
let tapCue = false;
$('tap').onpointerdown = e => {
  if (!e.isPrimary || e.button !== 0 || capture || drag || launcher || blocked() || $('voice').hidden) return;
  tapCue = $('interaction').value === 'meow';
  if (tapCue) gestureFeedback('start');
};
function cancelTapCue() {
  if (tapCue) gestureFeedback('silence');
  tapCue = false;
}
$('tap').onpointercancel = cancelTapCue;
// Touch generates pointerleave after pointerup but before click.
$('tap').onpointerleave = e => { if (e.buttons) cancelTapCue(); };
$('tap').onclick = e => {
  const sounded = tapCue && e.detail > 0;
  tapCue = false;
  if (capture) finish(false);
  else begin(null, sounded);
};
// Space normally produces a click on keyup. Activate once on keydown, including Enter.
for (const button of [$('hold'), $('tap')]) {
  button.onkeydown = e => {
    if (!['Enter',' '].includes(e.key) || e.altKey || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    if (!e.repeat && !tapCue && (!capture || capture.pointer === null)) button.click();
  };
}
// Reuse the handle's pointer capture for the background. A control press or
// an outside press that dismisses a popover must not also start a segment.
$('voice').onpointerdown = e => {
  if (!e.isPrimary || e.button !== 0 || capture) return;
  const button = e.target.closest('button');
  if (button === $('hold')) begin(e);
  else if (!button && phone.dataset.layout === 'full' && picker.hidden && morePanel.hidden) begin(e);
};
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
  tapCue = false;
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
    interaction = createInteractionFeedback($('interaction'), document.querySelectorAll('.player'), $('meow07'));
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

// Cloudsea QA 6 menu, offline sample actions only.
const moreButton = $('more'), morePanel = $('morePanel');
$('menuDismiss').onclick=()=>setMore(false,true);
function drawRail() {
  const rail = $('previewRail');
  function control(icon, label, action, pressed, disabled=false) {
    const b = document.createElement('button');
    b.title = label;
    b.setAttribute('aria-label', label);
    if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
    b.disabled = disabled;
    b.append(connectionIcon(icon));
    if (icon === 'screen') b.append(item('span','',label));
    b.onclick = event => {
      const index = [...rail.children].indexOf(b);
      action(event);
      if (!launcher && !b.isConnected) rail.children[index]?.focus({preventScroll:true});
    };
    return b;
  }
  const devices = computers.map(d => control('screen',deviceLabel(d)+(d.offline?'，离线':''),
    () => chooseDestination('computer', d),dest === 'computer' && computer === d && !d.offline,d.offline));
  rail.replaceChildren(control('mobile','留在手机',()=>chooseDestination('local'),dest==='local'),
    ...devices,control('plus','管理电脑',e=>connectFrom(e.currentTarget)));
}
function connectFrom(control) {
  if (capture || drag || launcher) return;
  setMore(false);
  openConnectionSheet();
  launcher = control;
}
$('connectItem').onclick = () => connectFrom(moreButton);
function setRailExpanded(open) {
  $('previewRail').hidden = !open;
  if (open) drawRail();
  $('railItem').textContent = open ? '收起右侧设备' : '展开右侧设备';
  $('railItem').setAttribute('aria-expanded', String(open));
}
$('railItem').onclick = () => {
  setRailExpanded($('previewRail').hidden);
  setMore(false,true);
};
function setMore(open, restoreFocus = false) {
  moreButton.setAttribute('aria-expanded', String(open));
  morePanel.hidden = $('menuDismiss').hidden = !open;
  if (open) {
    closePicker(false);
    $('editItem').hidden = $('copyItem').hidden = phone.dataset.layout === 'full';
    $('fullItem').hidden = phone.dataset.layout !== 'split';
    $('copyItem').textContent = '复制全文';
    const rect = moreButton.getBoundingClientRect();
    const home = $('home').getBoundingClientRect();
    morePanel.style.top = (rect.bottom - home.top + 2) + 'px';
    morePanel.style.left = Math.max(8, Math.min(home.width - morePanel.offsetWidth - 8,
      rect.left + rect.width / 2 - home.left - morePanel.offsetWidth / 2)) + 'px';
    $('connectItem').focus({preventScroll:true});
  } else if (restoreFocus) moreButton.focus({preventScroll:true});
}
moreButton.onclick = () => { if (!capture && !drag) setMore(morePanel.hidden); };
$('readItem').onclick = () => {
  setMore(false, true);
  $('reading').click();
};
$('openPreferences').onclick = () => { setMore(false); openDrawer(moreButton); };
for (const event of ['pointerdown', 'focusin']) {
  document.addEventListener(event, e => {
    if (!morePanel.hidden && e.target !== $('menuDismiss') && !moreButton.contains(e.target) && !morePanel.contains(e.target)) setMore(false);
  }, true);
}
document.addEventListener('keydown', e => {
  if (!morePanel.hidden && e.key === 'Tab') {
    const rows = morePanel.querySelectorAll('button:enabled:not([hidden])');
    const first = rows[0], last = rows[rows.length - 1];
    if (document.activeElement === (e.shiftKey ? first : last)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  }
  if (e.key === 'Escape' && !morePanel.hidden) {
    e.preventDefault();
    e.stopImmediatePropagation();
    setMore(false, true);
  }
}, true);
window.addEventListener('resize', () => { if (!morePanel.hidden) setMore(false, true); });

// The editor and copy action share one value. A gesture's trailing LF already
// separates the next segment; preserve all deliberate blank lines.
const draftValue = () => localDraft.map(({text}, index) =>
  index && !localDraft[index - 1].text.endsWith('\n') ? '\n' + text : text
).join('');
$('editItem').onclick = () => {
  setMore(false);
  $('draftSource').value = draftValue();
  $('draftEdit').showModal();
};
$('saveEdit').onclick = () => {
  const value = $('draftSource').value;
  if (value !== draftValue()) {
    const lines = value.match(/[^\n]*\n|[^\n]+$/g) || [];
    localDraft.splice(0, localDraft.length, ...lines.map(text => ({text})));
    showDraft();
  }
  $('draftEdit').close();
  moreButton.focus();
};
$('discardEdit').onclick = () => { $('draftEdit').close(); moreButton.focus(); };
$('copyItem').onclick = async () => {
  try { await navigator.clipboard.writeText(draftValue()); setMore(false,true); }
  catch { $('copyItem').textContent = '无法复制，请手动复制'; }
};
$('fullItem').onclick = () => { setMore(false,true); setLayout('full'); };
