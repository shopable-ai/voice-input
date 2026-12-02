'use strict';
const get = (id) => document.getElementById(id);
const pad = get('pad');
const record = get('record');
const editor = get('editor');
const preview = get('document-preview');
const directions = [...pad.querySelectorAll('[data-direction]')];
const labels = { up: '取消', upRight: '待办', right: '三级标题', downRight: '加粗', down: '换行', downLeft: '引用', left: '二级标题', upLeft: '列表', farLeft: '一级标题', farRight: '四级标题', farDown: '双换行' };
const sectors = ['right', 'downRight', 'down', 'downLeft', 'left', 'upLeft', 'up', 'upRight'];
const prefixes = { left: '## ', right: '### ', farLeft: '# ', farRight: '#### ', upLeft: '- ', upRight: '- [ ] ', downLeft: '> ' };
const longDrags = { left: 'farLeft', right: 'farRight', down: 'farDown' };
const highlights = { farLeft: 'left', farRight: 'right', farDown: 'down' };
const exampleText = '今天先做交互预览，再验证语音输入。';
const draftKey = 'gamejoypad.mobile.preview.draft';
const supportsRecognition = document.documentElement.dataset.recognition === 'live';
let recognitionReady = false;
let phase = 'idle';
let selected = null;
let direction = null;
let session = null;

function message(text, error = false) {
  get('status').textContent = text;
  get('status').dataset.error = String(error);
}

function setPhase(next) {
  phase = next;
  pad.dataset.phase = next;
  get('sample').disabled = next !== 'idle';
  get('timer').hidden = session?.demo ?? !recognitionReady;
  record.setAttribute('aria-disabled', String(next === 'recognizing'));
  const labels = {
    idle: recognitionReady ? '按住说话' : '按住演示',
    requesting: '连接麦克风',
    recording: session?.demo ? '正在演示' : '正在录音',
    recognizing: '正在转写',
  };
  get('record-label').textContent = labels[next];
  record.setAttribute('aria-label', labels[next]);
}

function showDirection(value) {
  direction = value;
  for (const button of directions) {
    button.setAttribute('aria-pressed', String(button.dataset.direction === (highlights[value] ?? value)));
  }
  get('format').textContent = labels[value] ?? '普通文字';
}

function reset(text, error = false) {
  clearInterval(session?.clock);
  clearTimeout(session?.limit);
  session = null;
  selected = null;
  setPhase('idle');
  showDirection(null);
  message(text, error);
}

function stopTracks(stream) {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

function microphoneMessage(error) {
  if (error.name === 'NotAllowedError') return '请在浏览器里允许麦克风，再按住说话。';
  if (error.name === 'NotFoundError') return '没有找到麦克风，可以先转写示例音频。';
  return '麦克风连接失败，可以先转写示例音频。';
}

async function begin(pointer, x = 0, y = 0) {
  if (phase !== 'idle') return;
  const demo = !recognitionReady;
  if (!demo && (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)) {
    return message('当前页面无法录音，可以先转写示例音频。', true);
  }
  const capture = { pointer, x, y, radius: pad.clientWidth / 2, selected, demo };
  session = capture;
  get('timer').textContent = '0:00';
  if (demo) {
    setPhase('recording');
    message('拖向要试的格式，松手写入示例文字。');
    return;
  }
  setPhase('requesting');
  message('正在打开麦克风，请继续按住。');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    if (session !== capture || capture.released) {
      stopTracks(stream);
      if (session === capture) reset(capture.cancelled ? '已取消录音。' : '麦克风已就绪，请重新按住说话。');
      return;
    }
    capture.stream = stream;
    const recorder = new MediaRecorder(stream);
    capture.recorder = recorder;
    const chunks = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = () => {
      stopTracks(stream);
      if (session !== capture) return;
      if (capture.cancelled) return reset('已取消本次录音。');
      const audio = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type });
      if (!audio.size || capture.duration < 230) return reset('录音太短，请按住说完再松手。');
      void transcribe(capture, audio);
    };
    recorder.onerror = () => {
      stopTracks(stream);
      if (session === capture) reset('录音失败，请重试。', true);
    };
    recorder.start();
    capture.started = performance.now();
    capture.clock = setInterval(() => {
      const seconds = Math.floor((performance.now() - capture.started) / 1000);
      get('timer').textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    }, 200);
    capture.limit = setTimeout(() => stop(capture), 60_000);
    setPhase('recording');
    message('正在录音，松手后开始转写。');
  } catch (error) {
    stopTracks(capture.stream);
    if (session === capture) reset(microphoneMessage(error), true);
  }
}

function stop(capture, cancelled = false) {
  if (!capture || session !== capture || capture.released) return;
  capture.released = true;
  capture.direction = direction;
  capture.cancelled = cancelled || direction === 'up';
  if (capture.demo) {
    if (capture.cancelled) return reset('已取消本次演示。');
    return writeTranscript(exampleText, capture.direction, true);
  }
  if (phase === 'requesting') return;
  clearInterval(capture.clock);
  clearTimeout(capture.limit);
  if (capture.recorder?.state !== 'recording') return;
  capture.duration = performance.now() - capture.started;
  setPhase('recognizing');
  message(capture.cancelled ? '正在取消录音…' : 'Mac96 正在转写…');
  capture.recorder.stop();
  stopTracks(capture.stream);
}

function updateDrag(event) {
  const dx = event.clientX - session.x;
  const dy = event.clientY - session.y;
  const distance = Math.hypot(dx, dy);
  if (distance < Math.max(21, session.radius * 0.22)) return showDirection(session.selected);
  const index = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8;
  const sector = sectors[index];
  showDirection(distance > session.radius * 0.93 ? longDrags[sector] ?? sector : sector);
}

async function transcribe(capture, audio) {
  setPhase('recognizing');
  message('Mac96 正在转写…');
  try {
    const response = await fetch('/api/recognize', {
      method: 'POST', body: audio,
      headers: { 'Content-Type': audio.type || 'application/octet-stream' },
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '转写失败，请重试。');
    if (session !== capture) return;
    const text = String(result.text ?? '').trim().replace(/\s+/g, ' ');
    if (!text) return reset('没有听到可识别的内容，可以再试一次。');
    writeTranscript(text, capture.direction);
  } catch (error) {
    if (session === capture) reset(error instanceof TypeError ? '连接中断，请重新转写。' : error.message, true);
  }
}

function writeTranscript(text, format, demo = false) {
  const line = format === 'downRight' ? '**' + text + '**' : (prefixes[format] ?? '') + text;
  const ending = format === 'farDown' ? '\n\n\n' : format === 'down' ? '\n\n' : '';
  const before = editor.value;
  const separator = !before.trim() || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  editor.value = before + separator + line + ending;
  render();
  reset((demo ? '已写入示例文字 · ' : '已写入文稿 · ') + (labels[format] ?? '普通文字'));
}

function inline(parent, line) {
  for (const part of line.split(/(\*\*[^*]+\*\*)/g)) {
    if (part.startsWith('**') && part.endsWith('**')) {
      const strong = document.createElement('strong');
      strong.textContent = part.slice(2, -2);
      parent.append(strong);
    } else if (part) parent.append(document.createTextNode(part));
  }
}

function markdown(value) {
  const fragment = document.createDocumentFragment();
  let list = null;
  let blankLines = 0;
  for (const line of value.split('\n')) {
    if (!line.trim()) {
      list = null;
      if (++blankLines >= 2) {
        const spacer = document.createElement('div');
        spacer.className = 'spacer';
        spacer.setAttribute('aria-hidden', 'true');
        fragment.append(spacer);
      }
      continue;
    }
    blankLines = 0;
    const bullet = /^- (?:\[([ xX])\] )?(.*)$/.exec(line);
    if (bullet) {
      if (!list) list = fragment.appendChild(document.createElement('ul'));
      const item = list.appendChild(document.createElement('li'));
      if (bullet[1] !== undefined) {
        item.className = 'task';
        const checkbox = item.appendChild(document.createElement('input'));
        checkbox.type = 'checkbox';
        checkbox.checked = bullet[1] !== ' ';
        checkbox.disabled = true;
        checkbox.setAttribute('aria-label', '待办');
      }
      inline(item, bullet[2]);
      continue;
    }
    list = null;
    const title = /^(#{1,4}) (.*)$/.exec(line);
    const quote = line.startsWith('> ');
    const element = document.createElement(title ? 'h' + title[1].length : quote ? 'blockquote' : 'p');
    inline(element, title ? title[2] : quote ? line.slice(2) : line);
    fragment.append(element);
  }
  return fragment;
}

function render() {
  const value = editor.value;
  if (value.trim()) {
    preview.replaceChildren(markdown(value));
  } else {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '试试摇杆，或点击示例按钮。';
    preview.replaceChildren(empty);
  }
  get('copy').disabled = !value.trim();
  const visible = value.trim() ? preview.textContent : '';
  get('count').textContent = [...visible.replace(/\s/g, '')].length + ' 字';
  try { localStorage.setItem(draftKey, value); } catch { /* Storage is optional. */ }
}

function showEditor(enabled) {
  get('show-preview').setAttribute('aria-pressed', String(!enabled));
  get('show-editor').setAttribute('aria-pressed', String(enabled));
  editor.hidden = !enabled;
  preview.hidden = enabled;
  if (enabled) editor.focus();
}

async function checkService() {
  const badge = get('service');
  if (!supportsRecognition) {
    badge.disabled = true;
    badge.title = '示例模式使用固定文字';
    return;
  }
  badge.dataset.state = 'checking';
  get('service-label').textContent = '正在连接';
  try {
    const response = await fetch('/api/health', { cache: 'no-store' });
    if (!response.ok || (await response.json()).status !== 'ok') throw new Error('offline');
    recognitionReady = true;
  } catch {
    recognitionReady = false;
  }
  badge.dataset.state = recognitionReady ? 'ready' : 'demo';
  get('service-label').textContent = recognitionReady ? 'Mac96 已连接' : '示例模式';
  get('instructions').textContent = recognitionReady ? '按住说话，拖向一个格式，松手转写。' : '按住并拖向一个格式，松手体验排版。';
  get('sample-label').textContent = recognitionReady ? '转写示例音频' : '插入示例文字';
  setPhase(phase);
  if (phase === 'idle' && !editor.value) message(recognitionReady ? '松手后，转写会写入文稿。' : '示例模式使用固定文字。');
}

for (const button of directions) {
  button.addEventListener('click', () => {
    if (phase !== 'idle') return;
    selected = selected === button.dataset.direction ? null : button.dataset.direction;
    showDirection(selected);
    message(selected ? '已选格式，可以试用摇杆或示例。' : '松手后，文字会写入文稿。');
  });
}
record.addEventListener('pointerdown', (event) => {
  if (phase !== 'idle' || event.button !== 0 || !event.isPrimary) return;
  event.preventDefault();
  record.setPointerCapture(event.pointerId);
  void begin(event.pointerId, event.clientX, event.clientY);
});
record.addEventListener('pointermove', (event) => {
  if (session?.pointer === event.pointerId && !session.released) updateDrag(event);
});
record.addEventListener('pointerup', (event) => {
  if (session?.pointer !== event.pointerId || session.released) return;
  updateDrag(event);
  stop(session);
});
for (const type of ['pointercancel', 'lostpointercapture']) {
  record.addEventListener(type, (event) => {
    if (session?.pointer === event.pointerId) stop(session, true);
  });
}
record.addEventListener('contextmenu', (event) => event.preventDefault());
record.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') return stop(session, true);
  if (![' ', 'Enter'].includes(event.key)) return;
  event.preventDefault();
  if (!event.repeat) void begin('keyboard');
});
record.addEventListener('keyup', (event) => {
  if (session?.pointer !== 'keyboard' || ![' ', 'Enter'].includes(event.key)) return;
  event.preventDefault();
  stop(session);
});
record.addEventListener('blur', () => { if (session?.pointer === 'keyboard') stop(session, true); });
get('sample').addEventListener('click', async () => {
  if (phase !== 'idle') return;
  if (selected === 'up') return reset('已取消示例。');
  if (!recognitionReady) return writeTranscript(exampleText, selected, true);
  const capture = { direction: selected };
  session = capture;
  setPhase('recognizing');
  message('正在读取示例…');
  try {
    const response = await fetch('sample.wav');
    if (!response.ok) throw new Error('sample');
    if (session === capture) await transcribe(capture, await response.blob());
  } catch {
    if (session === capture) reset('示例音频无法读取。', true);
  }
});
get('show-editor').addEventListener('click', () => showEditor(true));
get('show-preview').addEventListener('click', () => showEditor(false));
editor.addEventListener('input', render);
get('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(editor.value);
    message('已复制 Markdown。');
  } catch {
    showEditor(true);
    editor.select();
    message('已选中文稿，可使用系统复制。');
  }
});
get('service').addEventListener('click', checkService);
window.addEventListener('pagehide', () => {
  stopTracks(session?.stream);
  reset('松手后，文字会写入文稿。');
});

try { editor.value = localStorage.getItem(draftKey) ?? ''; } catch { /* Storage is optional. */ }
setPhase('idle');
render();
void checkService();
