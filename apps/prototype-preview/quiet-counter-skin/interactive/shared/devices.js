'use strict';
// Imported from preview-cloudsea-qa6.js via checks/import.cjs. Local simulation only.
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

$('editItem').onclick = () => {
  setMore(false);
  $('draftSource').value = draftValue();
  $('draftEdit').showModal();
};
$('saveEdit').onclick = () => {
  const value = $('draftSource').value;
  if (value !== draftValue()) {
    localDraft.splice(0,localDraft.length,...(value ? [{text:value}] : []));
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
