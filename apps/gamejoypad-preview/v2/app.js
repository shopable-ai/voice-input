'use strict';

const get = (id) => document.getElementById(id);
const record = get('record');
const track = get('track');
const editor = get('editor');
const preview = get('document-preview');
const sample = get('sample');
const copy = get('copy');
const feedbackPanel = get('feedback');
const buttons = [...document.querySelectorAll('[data-action]')];
const exampleText = get('transcript').textContent;
const seed = [
  '# 语音输入试用笔记',
  '',
  '把一段口述整理成有层次、可复制的 Markdown 文稿。',
  '',
  '## 本轮要验证',
  '',
  '- 用不同级别的标题组织内容',
  '- 比较换行和双换行的段落间距',
  '- 编辑源文稿，再回到排版预览',
].join('\n');

const draftKey = 'gamejoypad.mobile.preview.v2.draft';
const labels = {
  ordinary: '普通文字', up: '取消', upLeft: '列表', upRight: '待办',
  left: '二级标题', farLeft: '一级标题', right: '三级标题', farRight: '四级标题',
  down: '换行', farDown: '双换行', downLeft: '引用', downRight: '加粗',
};
const sectors = ['right', 'downRight', 'down', 'downLeft', 'left', 'upLeft', 'up', 'upRight'];
const farActions = { left: 'farLeft', right: 'farRight', down: 'farDown' };
const nearActions = Object.keys(farActions);
const deadZone = 21;
let selected = null;
let gesture = null;

function actionTone(action) {
  if (action.startsWith('far')) return 'far';
  if (action === 'up') return 'cancel';
  return action === 'ordinary' ? 'plain' : 'near';
}

function feedback(action, message, announce = false) {
  const tone = actionTone(action);
  feedbackPanel.dataset.tone = tone;
  get('action').textContent = labels[action];
  get('gesture-status').textContent = message;
  if (announce) get('announcement').textContent = message + '，' + labels[action];
}

function highlight(action) {
  for (const button of buttons) {
    button.setAttribute('aria-pressed', String(button.dataset.action === action));
  }
}

function updateOverflow() {
  const hasMore = !preview.hidden && preview.scrollHeight - preview.clientHeight - preview.scrollTop > 2;
  preview.parentElement.toggleAttribute('data-overflow', hasMore);
}

function render(scrollToEnd = false) {
  const source = editor.value;
  const oldTop = preview.scrollTop;
  if (source.trim()) {
    preview.replaceChildren(gameJoyMarkdown.render(source));
  } else {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '用手势写入示例，或切换到编辑开始写作。';
    preview.replaceChildren(empty);
  }
  copy.disabled = source.length === 0;
  if (scrollToEnd) {
    editor.setSelectionRange(source.length, source.length);
    editor.scrollTop = editor.scrollHeight;
    preview.scrollTop = preview.scrollHeight;
  } else {
    preview.scrollTop = oldTop;
  }
  updateOverflow();
  try { localStorage.setItem(draftKey, source); } catch { /* Storage is optional. */ }
}

function commit(action) {
  selected = null;
  highlight(null);
  if (action === 'up') {
    feedback(action, '已取消，文稿未改动', true);
    return;
  }
  editor.value = gameJoyMarkdown.append(editor.value, exampleText, action);
  render(true);
  const messages = { down: '已写入，段后换行', farDown: '已写入，段后双换行' };
  feedback(action, messages[action] ?? '已写入文稿', true);
}

function updateGesture(event) {
  const dx = event.clientX - gesture.x;
  const dy = event.clientY - gesture.y;
  const distance = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const sector = sectors[(Math.round(angle / (Math.PI / 4)) + 8) % 8];
  const action = distance < deadZone
    ? 'ordinary'
    : distance > gesture.farDistance ? (farActions[sector] ?? sector) : sector;
  const travel = Math.min(distance, gesture.farDistance + 20);
  feedbackPanel.style.setProperty('--travel-progress', travel / (gesture.farDistance + 20) * 100 + '%');
  track.style.setProperty('--angle', angle + 'rad');
  track.style.setProperty('--travel', travel + 'px');
  track.style.setProperty('--dx', travel * Math.cos(angle) + 'px');
  track.style.setProperty('--dy', travel * Math.sin(angle) + 'px');
  if (gesture.action === action) return;
  gesture.action = action;
  track.dataset.tone = actionTone(action);
  highlight(action);
  let message = '松手写入';
  if (action === 'up') message = '松手取消本次输入';
  else if (action.startsWith('far')) message = '远档 · 松手写入';
  else if (nearActions.includes(action)) message = '近档 · 松手写入';
  else if (action === 'ordinary') message = '拖动选格式，松手写普通文字';
  feedback(action, message);
}

function finishGesture(cancelled) {
  if (!gesture) return;
  const { pointer, action } = gesture;
  gesture = null;
  delete track.dataset.active;
  delete record.dataset.active;
  delete feedbackPanel.dataset.active;
  sample.disabled = false;
  if (record.hasPointerCapture(pointer)) record.releasePointerCapture(pointer);
  commit(cancelled ? 'up' : action);
}

record.addEventListener('pointerdown', (event) => {
  if (gesture || event.button !== 0 || !event.isPrimary) return;
  event.preventDefault();
  record.setPointerCapture(event.pointerId);
  const farDistance = Number.parseFloat(getComputedStyle(track).getPropertyValue('--far-distance'));
  gesture = { pointer: event.pointerId, x: event.clientX, y: event.clientY, farDistance };
  selected = null;
  sample.disabled = true;
  track.dataset.active = '';
  record.dataset.active = '';
  feedbackPanel.dataset.active = '';
  feedbackPanel.style.setProperty('--far-mark', farDistance / (farDistance + 20) * 100 + '%');
  updateGesture(event);
});
record.addEventListener('pointermove', (event) => {
  if (gesture?.pointer === event.pointerId) updateGesture(event);
});
record.addEventListener('pointerup', (event) => {
  if (gesture?.pointer !== event.pointerId) return;
  updateGesture(event);
  finishGesture(false);
});
for (const type of ['pointercancel', 'lostpointercapture']) {
  record.addEventListener(type, (event) => {
    if (gesture?.pointer === event.pointerId) finishGesture(true);
  });
}
record.addEventListener('contextmenu', (event) => event.preventDefault());
record.addEventListener('click', (event) => {
  // Pointer activation is handled on release. Keyboard and assistive activation fire click directly.
  if (!gesture && event.detail === 0) commit('ordinary');
});
window.addEventListener('blur', () => finishGesture(true));
window.addEventListener('pagehide', () => finishGesture(true));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) finishGesture(true);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && (gesture || selected)) {
    event.preventDefault();
    if (gesture) finishGesture(true);
    else commit('up');
  }
});

for (const button of buttons) {
  button.addEventListener('click', () => {
    if (gesture) return;
    const action = button.dataset.action;
    if (action === 'up') return commit(action);
    selected = selected === action ? null : action;
    highlight(selected);
    feedback(selected ?? 'ordinary', selected ? '已选格式 · 点击插入示例' : '拖过虚线进入远档', true);
  });
}
sample.addEventListener('click', () => {
  if (!gesture) commit(selected ?? 'ordinary');
});

function showEditor(edit, focus = false) {
  if (preview.hidden === edit) return;
  const previewWasAtEnd = preview.scrollHeight - preview.clientHeight - preview.scrollTop <= 2;
  get('show-preview').setAttribute('aria-pressed', String(!edit));
  get('show-editor').setAttribute('aria-pressed', String(edit));
  editor.hidden = !edit;
  preview.hidden = edit;
  if (edit) {
    if (previewWasAtEnd) editor.scrollTop = editor.scrollHeight;
    if (focus) editor.focus();
  } else {
    preview.scrollTop = preview.scrollHeight;
  }
  updateOverflow();
}
get('show-editor').addEventListener('click', () => showEditor(true, true));
get('show-preview').addEventListener('click', () => showEditor(false));
editor.addEventListener('input', () => render());
preview.addEventListener('scroll', updateOverflow);
new ResizeObserver(updateOverflow).observe(preview.parentElement);

copy.addEventListener('click', async () => {
  const value = editor.value;
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const wasEditing = !editor.hidden;
    const { selectionStart, selectionEnd } = editor;
    showEditor(true);
    editor.select();
    if (!document.execCommand('copy')) {
      editor.focus();
      editor.select();
      feedback(selected ?? 'ordinary', '已选中源文稿，请使用系统复制', true);
      return;
    }
    editor.setSelectionRange(selectionStart, selectionEnd);
    showEditor(wasEditing);
    copy.focus();
  }
  feedback(selected ?? 'ordinary', '已复制 Markdown', true);
});

const shell = document.querySelector('.device-shell');
const sizes = [...document.querySelectorAll('[data-size]')];
for (const button of sizes) {
  button.addEventListener('click', () => {
    const [width, height] = button.dataset.size.split(',');
    shell.style.setProperty('--device-width', width + 'px');
    shell.style.setProperty('--device-height', height + 'px');
    for (const option of sizes) option.setAttribute('aria-pressed', String(option === button));
  });
}

let draft = null;
try { draft = localStorage.getItem(draftKey); } catch { /* Storage is optional. */ }
editor.value = draft ?? seed;
render();
