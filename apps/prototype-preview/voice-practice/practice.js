'use strict';

const timeline = [
  { id: 'A', start: 0, end: 52, kind: 'audio', voice: 40, silence: 12 },
  { id: 'release', name: '松手间隔', start: 52, end: 56, kind: 'stop' },
  { id: 'B', start: 56, end: 87, kind: 'audio', voice: 24, silence: 7 },
  { id: 'pause', name: '主动暂停', start: 87, end: 94, kind: 'pause' },
  { id: 'C', start: 94, end: 110, kind: 'audio', voice: 13, silence: 3, cut: 102 },
  { id: 'missing', name: '音频缺失', start: 110, end: 112, kind: 'loss' },
  { id: 'D', start: 112, end: 126, kind: 'audio', voice: 10, silence: 4 },
];
const audioParts = timeline.filter(part => part.kind === 'audio');
const [a, b, c, d] = audioParts;
const duration = part => part.end - part.start;
const sum = (parts, measure) => parts.reduce((total, part) => total + measure(part), 0);
const totals = {
  elapsed: timeline.at(-1).end - timeline[0].start,
  audio: sum(audioParts, duration),
  voice: sum(audioParts, part => part.voice),
  silence: sum(audioParts, part => part.silence),
  release: duration(timeline[1]),
  pause: duration(timeline[3]),
  loss: duration(timeline[5]),
};
const clock = seconds => [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
const range = part => clock(part.start) + '–' + clock(part.end);
const name = part => part.name ?? '录音段 ' + part.id;

// Each click advances to a fixed point. No microphone or real-time clock is used.
const recording = (part, button, note) => ({ at: part.start, live: part.id, label: '模拟录制 · ' + part.id + ' 段', button, icon: 'stop', note });
const stages = [
  { at: 0, label: '准备开始', button: '开始模拟录音', icon: 'record', note: '示例按固定时间点推进，点击即可，无需等待。' },
  recording(a, '模拟松手，录完 A 段', '说完第一段时松手。示例 A 段共 52 秒。'),
  { at: a.end, label: 'A 段已录完', button: '续录 B 段', icon: 'record', note: '下一段从 00:56 开始。松手的 4 秒会留在时间轴上。' },
  recording(b, '录完 B 段', '模拟点「停止」结束本段，整场练习仍可继续。'),
  { at: b.end, label: 'B 段已录完', button: '暂停整场', icon: 'pause', note: '练习已跨过 60 秒。示例接下来主动暂停 7 秒。' },
  { at: b.end, label: '已主动暂停', button: '恢复并续录 C 段', icon: 'play', note: '恢复时跳到 01:34。主动暂停期间没有录音。' },
  recording(c, '录完 C 段', '01:42 切换识别请求，C 段音频保持连续。'),
  { at: c.end, label: 'C 段已录完', button: '继续录 D 段', icon: 'record', note: '示例在 01:50–01:52 缺失 2 秒。续录从 01:52 开始。' },
  recording(d, '录完 D 段', '示例的最后一段。录完即可结束整场并复盘。'),
  { at: d.end, label: '四段已录完', button: '结束练习，查看复盘', icon: 'arrow', note: '已录到 113 秒音频。这轮的进度只在当前页面内暂留。' },
];

const headings = [ ['录制示例', '录完、暂停和续录'], ['本次复盘', '时间轴与分析'], ['分享预览', '未来联网权限'] ];
const recipients = { parent: '林同学的家长', teacher: '周老师', coach: '陈教练' };
const scopes = { summary: '仅分析摘要', audio: '分析摘要和原音' };
const ranges = { all: '整场（00:00–02:06）', ...Object.fromEntries(audioParts.map(part => [part.id, part.id + ' 段（' + range(part) + '）'])) };
const accessHours = 24;
const expiryFormat = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const saveKey = 'yuhou.voice-practice.preview.fixed-example.v1';
const goals = {
  A: { label: 'A 段开头 · 交代起因', instruction: '用一句话交代这件小事为什么发生。' },
  B: { label: 'B 段开头 · 衔接重点', instruction: '到 B 段开头时，先用一句话提示接下来要讲的重点。' },
  D: { label: 'D 段结尾 · 总结结果', instruction: '在 D 段结尾用一句话说清结果。' },
};
let step = 0;
let stage = 0;
let reviewMode = 'timeline';
let selected = 'A';
let goalKey = 'B';
let nextGoal = null;
let grant = null;
let expiryTimer;
let saved = false;
try { saved = localStorage.getItem(saveKey) === 'saved'; } catch { /* Temporary review still works. */ }

const panel = document.querySelector('#panel');
const sidebar = document.querySelector('#sidebar');
const stepList = document.querySelector('#steps');
const announcer = document.querySelector('#announcer');

const paths = {
  record: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2" fill="currentColor"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>',
  pause: '<path d="M9 6v12m6-12v12"/>',
  play: '<path d="M8 5.5 18 12 8 18.5z"/>',
  arrow: '<path d="M4 12h15m-5-5 5 5-5 5"/>',
  back: '<path d="M20 12H5m5-5-5 5 5 5"/>',
  book: '<path d="M5 19V6a2 2 0 0 1 2-2h12v16H7a2 2 0 0 1 0-4h12M9 8h6m-6 4h4"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  repeat: '<path d="M5 8a8 8 0 1 1-1 7M5 3v5h5"/>',
};
const icon = key => key
  ? '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[key] + '</svg>'
  : '';
const badge = (label, extra = '') => `<span class="tag ${extra}">${label}</span>`;
const button = (label, action, style = '', symbol = '') => `<button type="button" data-action="${action}" class="button ${style}">${icon(symbol)}${label}</button>`;
const header = (title, note, status) => `<div class="section-header">
  <div><h2 id="panel-title" tabindex="-1">${title}</h2><p>${note}</p></div>${status}
</div>`;
const metric = (label, n) => `<div><dt>${label}</dt><dd>${n} <small>秒</small></dd></div>`;

function renderTrack(at, live, selection = '') {
  return `<div class="track" aria-hidden="true">
    ${timeline.map(part => {
      const kind = part.end > at && live !== part.id ? 'pending' : part.kind;
      const current = selection === part.id || live === part.id ? ' current' : '';
      const marker = part.cut && part.end <= at ? '<span class="track-symbol"></span>' : '';
      return `<span class="track-part ${kind}${current}">${part.kind === 'audio' ? part.id : ''}${marker}</span>`;
    }).join('')}
  </div><div class="track-endpoints" aria-hidden="true"><span>00:00</span><span>${clock(totals.elapsed)}</span></div>`;
}

function renderCapture() {
  const current = stages[stage];
  const recorded = audioParts.filter(part => part.end <= current.at).length;
  return header('录制示例', '四个录音段组成一次 2 分 06 秒的练习。', badge('模拟模式')) + `
    <div class="recorder">
      <svg class="recorder-wave" viewBox="0 0 250 88" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true">
        <path d="M5 42v4m10-11v18m10-25v32m10-28v24m10-43v62m10-51v40m10-28v16m10-27v38m10-56v74m10-61v48m10-55v62m10-45v28m10-21v14m10-27v40m10-32v24m10-54v84m10-68v52m10-63v74m10-54v34m10-44v54m10-37v20m10-33v46m10-35v24m10-17v10m10-7v4"/>
      </svg>
      <span class="tag ${current.live ? 'tag-live' : ''}"><span class="dot" aria-hidden="true"></span>${current.label}</span>
      <div class="recorder-clock" aria-label="整场时间 ${current.at} 秒">${clock(current.at)}</div>
      <p>${current.note}</p>
      <div class="action-row">${button(current.button, 'advance', 'button-primary', current.icon)}</div>
    </div>
    ${nextGoal ? '<div class="note next-goal"><h3>本轮目标 · ' + nextGoal.label + '</h3><p>' + nextGoal.instruction + '</p></div>' : ''}
    <div class="capture-progress">
      <div class="subhead"><h3>整场进度</h3><span>已录完 ${recorded} / ${audioParts.length} 段</span></div>
      ${renderTrack(current.at, current.live)}
      <p class="caption">录完一段后可继续同一场练习。松手、暂停和缺失照实记在时间轴上。</p>
    </div>
    <div class="capture-footer action-row">${button('直接查看完整示例', 'complete-example', 'button-link', 'arrow')}</div>`;
}

function detail(part) {
  if (part.kind === 'audio') {
    return `已定位到 ${clock(part.start)}。录到 ${duration(part)} 秒，其中发声 ${part.voice} 秒、段内静默 ${part.silence} 秒。${part.cut ? ' ' + clock(part.cut) + ' 切换识别请求，音频连续且只计一次。' : ''} 此示例只演示定位，无音频可播放。`;
  }
  if (part.kind === 'loss') return '缺失 2 秒，没有可回听的音频，不知道这段时间是否有人说话。';
  return (part.kind === 'stop' ? '松手间隔 4 秒' : '主动暂停 7 秒') + '，这段时间未录音，不计入静默。';
}

function renderTimeline() {
  const part = timeline.find(item => item.id === selected);
  return `<div class="review-track">
    <div class="subhead"><h3>整场时间轴</h3><span>选一行，查看定位详情</span></div>
    ${renderTrack(totals.elapsed, null, selected)}
  </div>
  <div class="selection" id="position-detail">
    <h3>${part.kind === 'audio' ? '回听定位' : '无可回听的音频'} · ${range(part)}</h3>
    <p>${detail(part)}</p>
  </div>
  <ol class="timeline-list" aria-label="示例时间轴条目">
    ${timeline.map(item => `<li><button type="button" class="timeline-btn" data-action="locate" data-part="${item.id}" aria-pressed="${item.id === selected}" aria-controls="position-detail">
      <span class="timeline-time">${range(item)}</span><span class="timeline-name">${name(item)}</span>
      <span class="timeline-hint">${item.cut ? '含请求切换' : item.kind === 'audio' ? '定位' : '未录到'}${icon(item.kind === 'audio' ? 'arrow' : '')}</span>
    </button></li>`).join('')}
  </ol>`;
}

function renderAnalysis() {
  const breakdown = [ ['发声', totals.voice], ['段内静默', totals.silence], ['松手间隔', totals.release], ['主动暂停', totals.pause], ['缺失', totals.loss], ['技术切段新增时长', 0] ];
  return `<section class="analysis-content" aria-labelledby="analysis-heading">
    <h3 id="analysis-heading">时长拆解</h3>
    <dl class="analysis-summary">${breakdown.map(([label, value]) => `<div><dt>${label}</dt><dd>${value} 秒</dd></div>`).join('')}</dl>
    <div class="note"><h3>这些数字怎么读</h3><p>${totals.voice} 秒发声 + ${totals.silence} 秒段内静默 = ${totals.audio} 秒音频。再加 ${totals.release} 秒松手、${totals.pause} 秒暂停和 ${totals.loss} 秒缺失，得到 ${totals.elapsed} 秒总历时。01:42 的技术切段只换请求，不增加时长。</p></div>
    <div class="note"><h3>语速、连贯性、语调和发音 · 未评估</h3><p>此例只提供段级时长，无法定位段内停顿或判断未录音时有无犹豫。评估语速和连贯性需要可信的转写与时间对齐。判断语调和发音需要可用的原音、适用的语言和足够把握，朗读还要对照原稿。</p></div>
    <div class="note goal-note"><h3>下一轮可以试试</h3>
      <label class="field">选择下一轮目标
        <select id="practice-goal">${Object.entries(goals).map(([key, goal]) => `<option value="${key}"${key === goalKey ? ' selected' : ''}>${goal.label}</option>`).join('')}</select>
      </label>
      <p id="goal-description">${goals[goalKey].instruction}</p><p>这是练习建议，未对原表达评分。</p>
    </div>
  </section>`;
}

function renderReview() {
  return header('本次复盘', '留在当前页面，可先看时间轴，再比较各类时长。', badge('本地 · 本次')) + `
    <dl class="metrics">${metric('总历时', totals.elapsed)}${metric('录到音频', totals.audio)}${metric('有效发声', totals.voice)}</dl>
    <div class="switcher" role="group" aria-label="复盘视图">
      <button type="button" class="button" data-action="timeline" aria-pressed="${reviewMode === 'timeline'}">时间轴定位</button>
      <button type="button" class="button" data-action="analysis" aria-pressed="${reviewMode === 'analysis'}">练习分析</button>
    </div>
    ${reviewMode === 'analysis' ? renderAnalysis() : renderTimeline()}
    <div class="panel-footer action-row">
      ${button('再练一轮', 'repeat', 'button-primary', 'repeat')}
      ${button('查看未来分享', 'sharing', '', 'arrow')}
    </div>`;
}

const options = choices => Object.entries(choices).map(([value, label]) => `<option value="${value}">${label}</option>`).join('');

function renderShare() {
  let content;
  if (grant?.state === 'active' && Date.now() >= grant.expiresAt) grant.state = 'expired';
  if (grant?.state === 'active') {
    const part = audioParts.find(item => item.id === grant.range);
    content = `<div class="note share-result">
      <h3 id="share-state" tabindex="-1">已授予访问 · 模拟</h3>
      <dl class="share-facts">
        <div><dt>接收人</dt><dd>${recipients[grant.person]}</dd></div>
        <div><dt>练习范围</dt><dd>${ranges[grant.range]}</dd></div>
        <div><dt>可见内容</dt><dd>${scopes[grant.scope]}</dd></div>
        <div><dt>有效期</dt><dd>授权后 ${accessHours} 小时，至本地时间 <span class="share-deadline">${expiryFormat.format(grant.expiresAt)}</span></dd></div>
        <div><dt>下载</dt><dd>不可下载</dd></div>
      </dl>
      <p>${part ? '仅包含所选段的复盘。该段共录到 ' + duration(part) + ' 秒音频。' : '包含本场四段的复盘。'} ${grant.scope === 'summary' ? '可查看时长拆解和练习建议。' : '可回听获准的原音，此例没有音频。'}</p>
      <div class="action-row">${button('撤回访问', 'revoke', 'button-danger')}</div>
    </div>`;
  } else if (grant) {
    content = `<div class="note share-result revoked">
      <h3 id="share-state" tabindex="-1">${grant.state === 'expired' ? '访问已到期' : '已撤回访问'} · 模拟</h3>
      <p>${recipients[grant.person]}已无法通过这条授权访问复盘内容。本地复盘和保存状态保持原样。</p>
      <div class="action-row">${button('重新选择接收人与范围', 'new-grant')}</div>
    </div>`;
  } else {
    content = `<form id="share-form" class="share-form">
      <label class="field">指定接收人
        <select id="recipient" name="person" required><option value="">请选择示例接收人</option>${options(recipients)}</select>
      </label>
      <label class="field">练习范围
        <select name="range" required><option value="">请选择整场或单段</option>${options(ranges)}</select>
      </label>
      <label class="field">可见内容
        <select name="scope" required><option value="">请选择可见范围</option>${options(scopes)}</select>
      </label>
      <dl class="share-rules"><div><dt>有效期</dt><dd>授权后 ${accessHours} 小时</dd></div><div><dt>下载</dt><dd>默认不可下载</dd></div></dl>
      <button class="button button-primary" type="submit">模拟授予访问</button>
    </form>`;
  }
  return header('未来分享权限', '只模拟未来联网版本的授权和撤回。当前未登录、未联网。', badge('未来功能', 'tag-amber')) + `
    <div class="share-context">${badge('访问方式 · 指定人员')}${badge('未成年人示例 · 不可公开', 'tag-neutral')}</div>
    <p class="caption share-policy">可限于整场或某一录音段。不会上传内容、发通知或生成分享链接。</p>
    ${content}
    <div class="panel-footer action-row">${button('返回本次复盘', 'back-to-review', '', 'back')}</div>`;
}

function renderSidebar() {
  const showSave = step === 1;
  const showOpen = step === 0 && stage === 0 && saved;
  sidebar.innerHTML = `<section class="aside-card">
    <div class="aside-title">${icon('book')}<h3>示例题目</h3></div>
    <p class="prompt">把一件小事讲清楚</p>
    <p>选一件最近解决的小事，讲讲起因、做法和结果。</p>
    ${badge('普通话 · 自由表达', 'tag-neutral')}
  </section>
  <section class="aside-card">
    <div class="aside-title">${icon('lock')}<h3>本地与保存</h3></div>
    <p>默认只做本次复盘，刷新或关闭即清除进度。主动保存可供下次打开，只在此浏览器保留固定示例的标记。</p>
    ${saved ? badge('示例已在此浏览器保存') : ''}
    ${showSave ? button(saved ? '移除本地保存' : '保存示例到本地', saved ? 'remove-save' : 'save') : ''}
    ${showOpen ? button('打开已保存示例', 'open-saved') : ''}
    <p id="storage-feedback" class="feedback"></p>
  </section>`;
}

function render(focusSelector) {
  stepList.innerHTML = headings.map(([title, note], index) => `<li class="step"${index === step ? ' aria-current="step"' : ''}>
    <span class="step-number" aria-hidden="true">${index + 1}</span><span><strong>${title}</strong><small>${note}</small></span>
  </li>`).join('');
  panel.innerHTML = [renderCapture, renderReview, renderShare][step]();
  renderSidebar();
  if (focusSelector) document.querySelector(focusSelector)?.focus();
}

function openReview() {
  step = 1;
  reviewMode = 'timeline';
  selected = 'A';
  render('#panel-title');
}

function changeSave(wantSave) {
  let note;
  try {
    if (wantSave) localStorage.setItem(saveKey, 'saved');
    else localStorage.removeItem(saveKey);
    saved = wantSave;
    note = saved ? '下次打开此预览时可以重新打开保存的示例。' : '已移除保存，当前页仍可继续本次复盘。';
  } catch {
    note = saved ? '此浏览器暂时无法移除保存。' : '此浏览器暂时无法保存，仍可继续本次复盘。';
  }
  renderSidebar();
  document.querySelector(saved ? '[data-action="remove-save"]' : '[data-action="save"]').focus();
  document.querySelector('#storage-feedback').textContent = note;
  announcer.textContent = note;
}

function advance() {
  if (stage === stages.length - 1) return openReview();
  stage += 1;
  render('[data-action="advance"]');
  announcer.textContent = stages[stage].label + '。' + stages[stage].note;
}

const actions = {
  advance,
  'complete-example': openReview,
  'open-saved': openReview,
  timeline: () => { reviewMode = 'timeline'; render('[data-action="timeline"]'); },
  analysis: () => { reviewMode = 'analysis'; render('[data-action="analysis"]'); },
  locate: target => {
    selected = target.dataset.part;
    render('[data-part="' + selected + '"]');
    const part = timeline.find(item => item.id === selected);
    announcer.textContent = range(part) + '。' + detail(part);
  },
  repeat: () => {
    nextGoal = goals[goalKey];
    step = 0;
    stage = 0;
    clearTimeout(expiryTimer);
    grant = null;
    render('#panel-title');
    announcer.textContent = '新一轮练习。' + nextGoal.instruction;
  },
  sharing: () => { step = 2; render('#panel-title'); },
  'back-to-review': () => { step = 1; render('#panel-title'); },
  save: () => changeSave(true),
  'remove-save': () => changeSave(false),
  revoke: () => { clearTimeout(expiryTimer); grant.state = 'revoked'; render('#share-state'); },
  'new-grant': () => { clearTimeout(expiryTimer); grant = null; render('#recipient'); },
};

document.addEventListener('click', event => {
  const target = event.target.closest('button[data-action]');
  if (target) actions[target.dataset.action]?.(target);
});

document.addEventListener('change', event => {
  if (event.target.id !== 'practice-goal' || !Object.hasOwn(goals, event.target.value)) return;
  goalKey = event.target.value;
  document.querySelector('#goal-description').textContent = goals[goalKey].instruction;
  announcer.textContent = goals[goalKey].instruction;
});

document.addEventListener('submit', event => {
  if (event.target.id !== 'share-form') return;
  event.preventDefault();
  const data = new FormData(event.target);
  const person = data.get('person');
  const scope = data.get('scope');
  const range = data.get('range');
  if (!Object.hasOwn(recipients, person) || !Object.hasOwn(scopes, scope) || !Object.hasOwn(ranges, range)) return;
  const validFor = accessHours * 60 * 60 * 1000;
  grant = { person, scope, range, state: 'active', expiresAt: Date.now() + validFor };
  expiryTimer = setTimeout(() => {
    grant.state = 'expired';
    if (step === 2) {
      const focus = panel.contains(document.activeElement) ? '#share-state' : undefined;
      render(focus);
      announcer.textContent = '模拟访问已到期。';
    }
  }, validFor);
  render('#share-state');
});

render();
