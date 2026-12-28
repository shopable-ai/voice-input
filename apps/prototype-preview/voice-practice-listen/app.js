'use strict';
// Offline preview. All sound is from the bundled examples. Free practice only runs a stopwatch.
const $ = id => document.getElementById(id);
const app = $('app'), sheet = $('sheet'), audio = $('audio');
const assets = '../../../apps/voice-input-mobile/assets/';
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const time = seconds => [Math.floor(seconds / 60), Math.floor(seconds % 60)].map(x => String(x).padStart(2, '0')).join(':');
const paths = {
  back: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', down: 'M6 9l6 6 6-6', close:'M6 6l12 12M6 18L18 6',
  person: 'M5 20v-1a6 5 0 016-5h2a6 5 0 016 5v1 M16 7a4 4 0 11-8 0 4 4 0 018 0',
  eye: 'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 11-6 0 3 3 0 016 0',
  hidden: 'M3 3l18 18M9 5q7-2 13 7l-3 4M15 19q-7 2-13-7l3-4M10 10a3 3 0 004 4',
  play: 'M7 4.5L19 12 7 19.5Z', pause:'M7 5h3v14H7zM15 5h3v14h-3z', stop:'M6 5h12q1 0 1 1v12q0 1-1 1H6q-1 0-1-1V6q0-1 1-1',
  flag:'M5 21V4q4-2 7 0t7 0v10q-4 2-7 0t-7 0', check:'M4 12l5 5L20 6',
  wave: 'M3 10v4M7.5 6v12M12 3v18M16.5 7v10M21 10v4', timer:'M21 14a9 9 0 11-18 0 9 9 0 0118 0M12 9v5l3 2M10 2h4M18 7l2-2',
  redo: 'M3 11a9 9 0 118 10M3 5v6h6M12 7v5l3 2',
  edit: 'M15 5l4 4M4 16L17 3l4 4L8 20l-5 1Z',
  sheet: 'M6 3h9l4 4v13H5V3ZM9 10h5M9 14h6M9 17h4',
  compare: 'M3 8h17l-4-4M21 16H4l4 4', skip: 'M5 6l10 6-10 6ZM18 5v14',
};
function icon(name, size = 20) {
  const filled = ['play','pause','stop'].includes(name);
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}" fill="${filled?'currentColor':'none'}" stroke="currentColor" stroke-width="${filled?1.2:1.8}" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
const button = (action, html, cls = '', attrs = '') => `<button type="button" data-act="${action}" class="${cls}" ${attrs}>${html}</button>`;
const named = (act, html, label, cls = '', attrs = '') => button(act, html, cls, `aria-label="${esc(label)}" title="${esc(label)}" ${attrs}`);
const mic = `<img src="${assets}gesture-handle.png" alt="" draggable="false">`;
const walk = window.walkSample;
const examples = {
  walk: {
    title: '周六去听鸟', outline: ['树后面传来一声口哨', '沿湖走到木桥，闭眼听鸟叫', '在哪儿集合，下雨怎么办'],
    who: '第一次来的朋友', goal: '记住集合时间和地点',
    src: 'field/walk.flac', duration: walk.duration, lines: walk.lines, peaks: walk.peaks, key: walk.key,
    advice: '第一句就说清在哪儿见',
    why: '开头先讲了听鸟的经历。把这句挪到前面，朋友一听就知道几点到、去哪儿等。',
    alt: 'field/again.flac', altText: walk.againLines[0][2],
    altEnd: walk.againLines[1][1], after: '先听时间、地点，再听故事。试试哪一种开头更容易记住约定。',
  },
  report: {
    title: '门店试点进展', outline: ['交班单解决了什么问题', '已上线八家，还有两家等权限', '需要的支援和复测安排'],
    who: '项目组', goal: '说出需要的支援和限制',
    src: '../voice-practice-long/sample.flac', duration: 154, lines: cues, peaks, key: 9,
    advice: '把请求和限制放在一起',
    why: '先说要几个人、用几天，再补一句「仍要等接口权限」。这样能一起交代人手和前提。',
    alt: 'adjacent.flac', altText: cues[9][2] + cues[7][2], altEnd: 27,
    after: '人手和权限是两件事。把它们放在一起听，调人能保证按时上线吗？',
  },
};
const initialDraft = [examples.walk.title, ...examples.walk.outline].join('\n\n');
let draft = initialDraft;
let topic, who, goal, hidden, run, review;
let screen = 'ready', rate = 1, full = false, split = 0.44;
let noticeId, frameId, playTo = null, playButton = null, playGeneration = 0;
function reset(source) {
  stopSound();
  topic = source;
  who = source.who;
  goal = source.goal;
  hidden = false;
  run = review = null;
  rate = 1;
  split = 0.44;
}
function notify(text) {
  clearTimeout(noticeId);
  $('notice').textContent = text;
  noticeId = setTimeout(() => { $('notice').textContent = ''; }, 2800);
}
function showSheet(title, content, type = '') {
  sheet.className = type;
  sheet.innerHTML = `<div class="sheetHead"><h2 id="sheet-title">${title}</h2>${named('close',icon('close'),'关闭','square')}</div>${content}`;
  sheet.showModal();
  sheet.scrollTop = 0;
}
function topBar(title, mode, actions = '') {
  return `<header>${named('back',icon('back',23), screen === 'ready' ? '返回本地文稿' : '返回','square')}
    <div class="identity"><h1 tabindex="-1">${title}</h1><small>${mode}</small></div>${actions}</header>`;
}
function intentRow(locked = false) {
  const text = [who,goal].filter(Boolean).map(esc).join(' · ') || '添加听众和目标（选填）';
  const html = icon('person',18) + `<span>${text}</span>`;
  return locked ? `<div class="intent">${html}</div>` : named('intent',html + icon('right',16), '听众和目标，'+text,'intent');
}
function chooseContent() {
  const items = Object.entries(examples).map(([id, ex]) => button('topic',
    `${icon('wave')}<span>${ex.title}</span><small>合成音 · ${time(ex.duration)}</small>${topic === ex ? icon('check') : ''}`,
    'row', `data-id="${id}"`)).join('');
  showSheet('练习内容', items + button('write',icon('edit') + '<span>自己讲</span><small>可用提纲或脱稿 · 仅计时</small>','row') +
    `<p>预览使用本地合成音演示录音和回听。不会打开麦克风，刷新后清空。</p>`);
}
function writeOutline() {
  const content = topic.src ? '' : topic.outline.join('\n');
  showSheet('自己讲', `<label>提纲（选填）<textarea id="outline" maxlength="2400" rows="6" placeholder="写几个关键词提醒自己，也可以直接开讲">${esc(content)}</textarea></label>
    <p>这里可以计时、标记和重练。预览不开麦，没有录音和自动点评。</p>${button('use', '用这个练习','primary wide')}`);
}
function editIntent() {
  showSheet('听众和目标', `<label>讲给谁听<input id="who" maxlength="40" value="${esc(who)}" placeholder="留空也可以练习"></label>
    <label>希望对方听完能…<textarea id="goal" rows="2" maxlength="120" placeholder="用自己的话写下希望对方记住或做到的事">${esc(goal)}</textarea></label>
    <p>都可以留空。自定目标会带到复盘，供你对照原话自查。</p>
    <div class="actions">${button('clear-intent','清空','secondary')}${button('save-intent','完成','primary')}</div>`);
}
function splitter() {
  return '<div id="split" role="separator" aria-label="调整文稿高度" aria-orientation="horizontal" tabindex="0" aria-valuemin="20" aria-valuemax="70"><i></i></div>';
}
function paper() {
  const drill = run?.kind === 'line';
  const toggle = button('hide',icon(hidden?'hidden':'eye',17) + (hidden?'看稿':'藏稿'),'plain',`aria-pressed="${hidden}"`);
  const edit = !run && !topic.src ? button('write',icon('edit',16)+'编辑','plain') : '';
  const title = drill ? '再练这句' : topic.title;
  const text = drill ? `<p class="prompt">${esc(review.lines[review.focus][2])}</p>` :
    topic.src ? `<ol>${topic.outline.map(point=>`<li>${esc(point)}</li>`).join('')}</ol>` :
    `<p class="notes">${esc(topic.outline.join('\n') || '脱稿练习，想到哪儿就讲到哪儿。')}</p>`;
  return `<section class="paper"><div class="pageTitle"><h2>${esc(title)}</h2>${edit}${toggle}</div>
    <div class="manuscript">${hidden ? '<p class="conceal">提纲已隐藏，试着用自己的话讲。</p>' : text}</div>
    ${intentRow(!!run)}</section>`;
}
function recorder() {
  const live = !!run, demo = live ? run.kind === 'demo' : !!topic.src;
  const actions = live ? '' : button('choose','换内容'+icon('down',16),'plain switch');
  const heading = topBar('口语练习', demo ? '合成音演示 · 不开麦' : '自主练习 · 仅计时，不录音', actions);
  return heading + `<div class="work">${paper()}${splitter()}
    <section class="voice ${live?'live':'ready'}">${live ? liveControls() : startControls(demo)}</section></div>`;
}
function startControls(demo) {
  const shortcut = demo ? button('example',icon('play',15)+'直接看复盘','shortcut') : '';
  return `<div class="caption">${icon(demo?'wave':'timer',18)}<span>${demo ? '示例音频　'+time(topic.duration) : '准备好后，点下方按钮开始计时'}</span>${shortcut}</div>
    <div class="center">
      ${named('start', `<span class="rings"><span class="round">${demo ? mic : icon('timer',40)}</span></span><strong>${demo?'开始练习':'开始计时'}</strong>`,
        demo?'开始练习':'开始计时','start')}
      <p>轻点连续讲，也可按住讲、松手暂停</p>
    </div>${demo ? button('write',icon('edit',16)+'用自己的提纲练习','plain self') : ''}`;
}
function liveControls() {
  const pause = run.pausedAt !== null, demo = run.kind === 'demo';
  const label = pause ? '已暂停' : demo ? '模拟录音中' : '计时中';
  const middle = `<div class="clock"><span id="counter">00:00</span>${demo?`<small> / ${time(topic.duration)}</small>`:''}</div>
    <div id="gap"></div><div class="transport">
    ${button(pause?'resume':'pause',icon(pause?'play':'pause',21)+(pause?'继续':'暂停'),'transportBtn')}
    ${button('stop',`<span class="round stop">${icon('stop',35)}</span>${demo?'停止并复盘':'结束练习'}`,'transportBtn stopBtn')}
    ${button('mark',icon('flag',22)+'<span id="marks" role="status">标记</span>','transportBtn')}</div>`;
  return `<div class="caption current"><b>${label}</b><span id="caption"></span></div><div class="center">${middle}</div>
    ${demo ? button('example',icon('skip',18)+'跳到完整示例复盘','plain self') : `<p class="self">${esc(reminder() || '只计时，不会采集声音')}</p>`}`;
}

// A stopped sample only exposes the part played so far. A complete example is an explicit shortcut.
function begin(kind) {
  stopSound();
  run = {kind, started:performance.now(), elapsed:0, gaps:0, pausedAt:null, marks:[]};
  render('live','pause');
  if (kind === 'demo') play(topic.src, 0, topic.duration);
  tick();
}
function elapsed() {
  if (run.pausedAt !== null) return run.elapsed;
  if (run.kind === 'demo') return Math.min(audio.currentTime, topic.duration);
  return run.elapsed + (performance.now() - run.started)/1000;
}
function gaps() {
  return run.gaps + (run.pausedAt === null ? 0 : (performance.now() - run.pausedAt)/1000);
}
function tick() {
  if (!run) return;
  const pos = elapsed(), gap = gaps();
  $('counter').textContent = time(pos);
  $('gap').textContent = gap > 0 ? `已暂停 ${time(gap)} · 共历时 ${time(pos + gap)}` : '';
  const marked = run.marks.length ? `标记 ${run.marks.length}` : '标记';
  if ($('marks').textContent !== marked) $('marks').textContent = marked;
  const line = run.kind === 'demo' && !hidden && topic.lines.find(([a,b]) => pos >= a && pos < b);
  const label = run.pausedAt !== null ? '点「继续」接着讲，或在这里结束' : line ? line[2] : '想回顾的地方，点一下标记';
  if ($('caption').textContent !== label) $('caption').textContent = label;
  if (run.kind === 'demo' && playTo !== null && pos >= playTo) return finish(true);
  cancelAnimationFrame(frameId);
  frameId = requestAnimationFrame(tick);
}
function pauseRun() {
  if (!run || run.pausedAt !== null) return;
  stopSound();
  run.elapsed = elapsed();
  run.pausedAt = performance.now();
  render('live','resume');
  tick();
}
function resumeRun() {
  run.gaps = gaps();
  run.pausedAt = null;
  run.started = performance.now();
  render('live','pause');
  if (run.kind === 'demo') play(topic.src, run.elapsed, topic.duration);
  tick();
}
function finish(complete = false, shortcut = false) {
  const length = complete ? topic.duration : elapsed();
  const demo = !run || run.kind === 'demo';
  const record = {length, gap:run && !shortcut ? gaps() : 0, marks:run?.marks || [], kind:run?.kind, who, goal, cue:review?.focus};
  cancelAnimationFrame(frameId);
  stopSound();
  run = null;
  if (demo) {
    const lines = topic.lines.filter(([start]) => start < length).map(([start,end,text]) =>
      [start,Math.min(length,end),end <= length ? text : '只播到了半句，点这里回听片段。',end > length]);
    const focus = record.marks.length ? lineAt(lines,record.marks.at(-1)) : complete ? topic.key : Math.max(0,lines.length-1);
    review = {...record, lines, focus, complete, tab:'hint', rounds:[], notes:new Map(), cursor:0};
  } else {
    if (!review) review = {lines:[],tab:'hint', rounds:[], notes:new Map()};
    review.rounds.push(record);
  }
  hidden = false;
  render('review');
}
function lineAt(lines, sec) {
  return Math.max(0, lines.findLastIndex(([start]) => start <= sec));
}
function stopSound() {
  ++playGeneration;
  playTo = null;
  audio.pause();
  if (playButton) playButton.setAttribute('aria-pressed','false');
  playButton = null;
  cancelAnimationFrame(frameId);
}
function play(src, at, until, trigger) {
  const same = trigger && trigger === playButton;
  stopSound();
  if (same) return;
  const generation = playGeneration;
  if (audio.getAttribute('src') !== src) audio.src = src;
  audio.currentTime = at;
  audio.playbackRate = run ? 1 : rate;
  playTo = until;
  playButton = trigger;
  trigger?.setAttribute('aria-pressed','true');
  audio.play().catch(() => {
    if (generation !== playGeneration) return;
    stopSound();
    if (run) pauseRun();
    const error = '音频未能播放，请检查本地文件或重试。';
    if (sheet.open) sheet.querySelector('p').textContent = error;
    else notify(error);
  });
  if (!run) playbackFrame();
}
function endSound() {
  if (playTo === null) return;
  if (run) return finish(true);
  if (!sheet.open) {
    review.cursor = playTo >= review.length ? 0 : playTo;
    paintPlayer();
  }
  stopSound();
}
function playbackFrame() {
  if (playTo === null || run) return;
  if (audio.currentTime >= playTo) return endSound();
  if (!sheet.open) {
    review.cursor = audio.currentTime;
    paintPlayer();
  }
  frameId = requestAnimationFrame(playbackFrame);
}
audio.addEventListener('ended', endSound);
audio.addEventListener('timeupdate', () => {
  if (playTo !== null && audio.currentTime >= playTo) endSound();
});
function paintPlayer() {
  if (!$('scrub')) return;
  const pos = review.cursor;
  $('readout').textContent = time(pos);
  $('scrub').value = pos;
  $('scrub').setAttribute('aria-valuetext',time(pos));
  $('played').setAttribute('width', 300 * pos / review.length);
  const active = lineAt(review.lines,pos);
  const current = $('lines')?.children[active];
  if (current && !current.classList.contains('playing')) {
    $('lines').querySelector('.playing')?.classList.remove('playing');
    current.classList.add('playing');
    if (playButton?.dataset.act === 'play') current.scrollIntoView({block:'nearest'});
  }
}
function wave() {
  const n = Math.max(1,Math.ceil(topic.peaks.length * review.length / topic.duration));
  const bars = Array.from({length:75},(_,i) => {
    const samples = topic.peaks.slice(Math.floor(i*n/75),Math.ceil((i+1)*n/75));
    const h = Math.max(1, Math.sqrt(samples.reduce((sum,v)=>sum+v*v,0) / samples.length) / 4);
    return `M${4*i+2} ${20-h}v${2*h}`;
  }).join('');
  return `<svg viewBox="0 0 300 40" preserveAspectRatio="none" aria-hidden="true"><defs><clipPath id="progress"><rect id="played" height="40" width="0"/></clipPath></defs><g stroke-linecap="round" stroke-width="2.4"><path d="${bars}" stroke="#93bdb4"/><path d="${bars}" stroke="#08786d" clip-path="url(#progress)"/></g></svg>`;
}
const playPause = (size=18) => icon('play',size) + icon('pause',size);
function player() {
  if (!review.length) return '';
  return `<div class="player">
    ${named('play',playPause(24),'播放或暂停整段','playBtn','aria-pressed="false"')}
    <div class="audioTrack"><div class="wave">${wave()}<input aria-label="回听位置" type="range" id="scrub" min="0" max="${review.length}" step="0.1" value="0"></div>
    <div class="times"><span id="readout">00:00</span><span>${time(review.length)}</span></div></div>
    ${named('rate',rate+'×','切换回听速度','speed')}</div>`;
}

function noteKey() { return JSON.stringify([who,goal,review?.focus]); }
function reminder() { return review?.notes.get(noteKey()) || ''; }
function reminderLink() {
  return button('reminder',icon('edit',16)+`<span>${esc(reminder() || '给下一遍留一句提醒')}</span>`,'plain reminder');
}
function myQuestion() {
  if (goal) return `听完这段，${esc(who || '听众')}能${esc(goal).replace(/[。？！?]+$/u,'')}吗？`;
  if (who) return `听完这段，${esc(who)}会记住哪句话？`;
  return '听完这段，最想让人记住哪句话？';
}
function summary() {
  const {lines, focus, complete} = review;
  const line = lines[focus];
  if (!line) return '<p>还没有可回听的片段，重新开始或查看完整示例。</p>';
  if (line[3]) return `<section class="insight"><h2>回听停下前的片段</h2>
    ${named('clip',`<span>${playPause(17)} ${time(line[0])} – ${time(line[1])}</span>${line[2]}`,'回听片段','quote',`data-i="${focus}" aria-pressed="false"`)}
    <p>${myQuestion()}</p>${reminderLink()}</section>`;
  const original = goal === topic.goal && who === topic.who;
  const suggestion = original && complete && focus === topic.key;
  const title = suggestion ? topic.advice : '听听这句说清楚了吗';
  const label = suggestion ? '示例建议' : '自己听一听';
  const feedback = suggestion ? topic.why : myQuestion();
  const more = suggestion ? button('compare', icon('compare',18)+'对比两种开头','compare') :
    button('tab','换一句回听'+icon('right',16),'compare','data-id="lines"');
  const source = topic === examples.report && [4,5,7,9].includes(focus) ?
    button('reference',icon('sheet',16)+'核对试点手记','plain') : '';
  return `<section class="insight"><small>${label}</small><h2>${title}</h2>
    ${named('clip',`<span>${playPause(17)} ${time(line[0])}</span>${esc(line[2])}`,'回听这句 '+time(line[0]),'quote',`data-i="${focus}" aria-pressed="false"`)}
    <p>${feedback}</p><div class="links">${more}${source}</div>${reminderLink()}</section>`;
}
function transcript() {
  return `<div id="lines">${review.lines.map(([at,,text],i) => {
    const marked = review.marks.some(pos=>lineAt(review.lines,pos) === i);
    return `<div class="sentence ${i===review.focus?'selected':''}">
      ${named('clip',`<small>${playPause(15)}${time(at)}${marked?icon('flag',14):''}</small>${esc(text)}`,'回听 '+time(at)+' '+text,'lineText',`data-i="${i}" aria-pressed="false"`)}
      ${named('select',review.lines[i][3]?'选片段':'选这句','选择 '+time(at)+' 作为重点','pick',`data-i="${i}"`)}</div>`;
  }).join('')}</div>`;
}
function attempts() {
  const last = review.rounds.at(-1);
  if (!last) return '';
  if (last.who !== who || last.goal !== goal || (last.kind==='line' && last.cue !== review.focus)) return '';
  return `<div class="attempt">${icon('check',16)} 第 ${review.rounds.length} 次${last.kind==='line'?'单句':'整段'}练习 · ${time(last.length)}　仅计时</div>`;
}
function reviewPage() {
  const demo = !!topic.src;
  const head = topBar('本次复盘',demo ? topic.title + (review.complete ? ' · 合成示例' : ' · 示例片段') : '自主练习 · 未录音', button('done','完成','plain switch'));
  const canDrill = demo && review.lines.length && !review.lines[review.focus][3];
  const footer = `<footer class="actions">${canDrill ? button('whole','整段再练','secondary') + button('line',icon('redo',18)+'再练这句','primary') : button('whole',demo?'照提纲自己讲':'再讲一遍','primary wide')}</footer>`;
  if (!demo) {
    const last = review.rounds.at(-1);
    return head + intentRow() + `<section class="body selfReview">${attempts()}
      <h2>${myQuestion()}</h2><p>${last.marks.length ? '回想一下标记时讲了什么，下一遍只改一个地方。' : '下一遍试试先讲重点，再补充细节。'}</p>
      ${reminderLink()}
      <ol>${review.rounds.map((r,i) => `<li>第 ${i+1} 遍 · 讲了 ${time(r.length)} · 暂停 ${time(r.gap)}
      ${r.who !== who || r.goal !== goal ? `<small>当时的目标　${esc([r.who,r.goal].filter(Boolean).join(' · ') || '自由表达')}</small>` : ''}
      ${r.marks.length?`<small>标记　${r.marks.map(time).join('　')}</small>`:''}</li>`).join('')}</ol></section>` + footer;
  }
  const tab = (id,title) => button('tab',title,'tab',`data-id="${id}" aria-pressed="${review.tab===id}"`);
  const detail = review.gap ? `暂停 ${time(review.gap)} · 历时 ${time(review.length+review.gap)}` : '';
  return head + intentRow() + player() +
    `<nav>${tab('hint','看重点')}${tab('lines','逐句回听')}<small>${detail}</small></nav>
    <div class="body" id="reviewBody">${review.tab === 'hint' ? summary() : transcript()}
    ${!review.complete ? button('example', '看完整示例复盘'+icon('right',16),'plain jump') : ''}</div>
    ${attempts()}${footer}`;
}
function compare() {
  const choice = (id,label,end,text) => button('sample',
    `<span>${playPause(18)} ${label} <small>00:00 – ${time(end)}</small></span>${esc(text)}`,'listen',`data-id="${id}" aria-pressed="false"`);
  const original = topic.lines.slice(0,2).map(l=>l[2]).join('');
  const change = topic === examples.walk ? topic.altText + topic.lines[0][2] : topic.altText;
  showSheet('对比两种开头', choice('original','原来的开头',topic.lines[1][1],original) + choice('new','把重点往前放',topic.altEnd,change) +
    `<p>${topic.after} 两段都是合成示例。</p>${button('line','再练这句','primary wide')}`);
}
function reference() {
  showSheet('《交班试点手记》', `<p>自拟材料 v1 · 第 2 章，第 2–3 段</p>
    <blockquote>本周目标十家，已上线八家。两家待接口授权。上线只记首次交班，复用与付费未测。</blockquote>
    <blockquote>拟申请一名工程师支援两天。汇报人负责联调，周五复测，权限仍由对方开放。</blockquote>
    <p>手记能核对试点范围和申请内容。是否批准、是否持续使用仍待确认。</p>`);
}

// A small facsimile of DraftToolbar and Board demonstrates the proposed entry and exit.
function home() {
  const tool = (name, label, act) => named(act || 'outside',`<img src="${assets}toolbar/${name}.png" alt="">`,label,'square');
  return `<header class="homeBar">${named('outside','⚙︎','打开设置','square settings')}
    <div class="identity"><h1 tabindex="-1">本地文稿</h1><small>本地写入</small></div>
    ${full?'':tool('edit','编辑文稿','edit-draft')+tool('copy','复制全文')}
    ${tool(full?'split':'expand',full?'显示文稿':'全屏语音','full')}${tool('more','更多操作','more')}${tool('devices-collapsed','展开右侧设备')}</header>
    <div class="work">${full?'':`<section class="paper document">${esc(draft || '文稿为空')}</section>${splitter()}`}
    <section class="voice home"><div class="caption"><span>轻点这里录音，或按住麦克风说话</span></div>
    <div class="board"><div class="axes"></div><span>↑ 取消</span><span>↖ 列表</span><span>待办 ↗</span><span>H1</span><span>H2</span><span>H3</span><span>H4</span><span>↙ 引用</span><span>加粗 ↘</span><span>换行</span><span>双换行</span>
    ${named('outside',mic,'语音操作区','round')}</div>
    </section></div>`;
}
function showMenu() {
  const item = (label,act='outside') => button(act,label,'menuItem');
  showSheet('更多操作',item('发送到电脑')+item('电脑连接')+item('口语练习','enter')+'<hr>'+item('设置'),'menu');
  sheet.style.top = (app.querySelector('header').getBoundingClientRect().bottom+1)+'px';
}
function render(next, focus) {
  if (screen !== next) $('notice').textContent = '';
  screen = next;
  app.dataset.screen = screen;
  app.innerHTML = screen === 'home' ? home() : screen === 'review' ? reviewPage() : recorder();
  if ($('split')) resize();
  if (next === 'review') paintPlayer();
  const to = focus && app.querySelector(`[data-act="${focus}"]`);
  (to || app.querySelector('h1')).focus({preventScroll:true});
}
function resize(value = split) {
  if (!$('split')) return;
  const area = $('split').parentElement;
  const max = Math.min(.7,1 - Math.min(area.clientHeight * .64,screen==='home'?264:254) / area.clientHeight);
  split = Math.max(.2, Math.min(value, max));
  $('split').setAttribute('aria-valuenow',Math.round(split*100));
  $('split').setAttribute('aria-valuemax',Math.round(max*100));
  area.querySelector('.paper').style.flexBasis = (split*100)+'%';
}
function back() {
  if (run) {
    pauseRun();
    showSheet('结束这次练习？',`<p>返回会放弃本次的计时和标记。</p><div class="actions">${button('abandon','放弃本次','secondary')}${button('close','留在练习','primary')}</div>`);
  } else if (screen === 'review') {
    stopSound();
    review = null;
    render('ready');
  } else if (screen === 'ready') {
    reset(examples.walk);
    render('home','more');
  }
}
function seek() {
  review.cursor = Number($('scrub').value);
  if (playButton) {
    stopSound();
    if (review.cursor < review.length) play(topic.src, review.cursor, review.length, app.querySelector('[data-act="play"]'));
  }
  paintPlayer();
}
function applyIntent() {
  const w = $('who').value.trim(), g = $('goal').value.trim();
  if (review && (w !== who || g !== goal)) {
    review.tab = 'hint';
  }
  who = w; goal = g;
  sheet.close();
  render(screen,'intent');
}
function act(btn) {
  const {act, id, i} = btn.dataset;
  if (sheet.open && !['sample','clear-intent','save-intent','use','save-draft','save-note'].includes(act)) sheet.close();
  switch (act) {
    case 'close': break;
    case 'back': back(); break;
    case 'done': reset(examples.walk); render('home','more'); break;
    case 'abandon': run = null; cancelAnimationFrame(frameId); render(review?'review':'ready'); break;
    case 'outside': notify('这里只预览口语练习，请点「更多操作」。'); break;
    case 'more': showMenu(); break;
    case 'full': full = !full; render('home','full'); break;
    case 'edit-draft': showSheet('编辑示例文稿',`<label>本地文稿<textarea id="draft" rows="8" maxlength="2400">${esc(draft)}</textarea></label>${button('save-draft','保存文稿','primary wide')}`); break;
    case 'save-draft': draft = $('draft').value; sheet.close(); render('home','edit-draft'); break;
    case 'enter':
      if (draft === initialDraft) reset(examples.walk);
      else reset({title:'本地文稿',outline:draft.split('\n'),who:'',goal:''});
      render('ready'); break;
    case 'choose': chooseContent(); break;
    case 'topic': reset(examples[id]); render('ready'); break;
    case 'write': writeOutline(); break;
    case 'use': {
      const outline = $('outline').value.trim().split('\n');
      reset({title:outline[0]?'我的提纲':'自由表达', outline, who:topic.src?'':who, goal:topic.src?'':goal});
      sheet.close(); render('ready'); break;
    }
    case 'intent': stopSound(); editIntent(); break;
    case 'clear-intent': $('who').value = $('goal').value = ''; break;
    case 'save-intent': applyIntent(); break;
    case 'reminder':
      stopSound();
      showSheet('下一遍只改一处',`<label>练习时提醒我<textarea id="note" maxlength="32" rows="2" placeholder="比如，先说重点再讲故事">${esc(reminder())}</textarea></label>
        <p>这句话会显示在下次练习的计时区。结束本场即清空。</p>${button('save-note','完成','primary wide')}`);
      break;
    case 'save-note': review.notes.set(noteKey(), $('note').value.trim()); sheet.close(); render('review','reminder'); break;
    case 'hide': hidden = !hidden; render(screen,'hide'); break;
    case 'start': begin(topic.src?'demo':'whole'); break;
    case 'pause': pauseRun(); break;
    case 'resume': resumeRun(); break;
    case 'stop': finish(); break;
    case 'example': finish(true,true); break;
    case 'mark': {
      const at = elapsed();
      if (!run.marks.length || at - run.marks.at(-1) > .1) run.marks.push(at);
      break;
    }
    case 'play': play(topic.src,review.cursor >= review.length ? 0 : review.cursor,review.length,btn); break;
    case 'clip': play(topic.src,review.lines[i][0],review.lines[i][1],btn); break;
    case 'rate': rate = ({1:1.25,1.25:1.5,1.5:.75,.75:1})[rate]; audio.playbackRate = rate; btn.textContent = rate+'×'; break;
    case 'select': review.focus = Number(i); review.cursor = review.lines[i][0]; review.tab = 'hint'; stopSound(); render('review','clip'); break;
    case 'tab': {
      stopSound(); review.tab = id; render('review');
      app.querySelector(`[data-act="tab"][data-id="${id}"]`).focus();
      if (id==='lines') $('lines').children[review.focus]?.scrollIntoView({block:'center'});
      break;
    }
    case 'reference': stopSound(); reference(); break;
    case 'compare': stopSound(); compare(); break;
    case 'sample': play(id==='new'?topic.alt:topic.src,0,id==='new'?topic.altEnd:topic.lines[1][1],btn); break;
    case 'whole': case 'line': begin(act); break;
  }
}
// Capture on the persistent app so replacing the controls during a hold cannot lose pointerup.
let hold = null, resizing = null;
app.addEventListener('pointerdown',event => {
  if (!event.isPrimary || event.button !== 0) return;
  if (event.target.closest('#split')) {
    resizing = event.pointerId;
    app.setPointerCapture(event.pointerId);
  } else if (event.target.closest('[data-act="start"]')) {
    hold = {id:event.pointerId, timer:setTimeout(() => {
      if (!hold) return;
      app.setPointerCapture(hold.id);
      hold.active = true;
      begin(topic.src?'demo':'whole');
    },350)};
  }
});
app.addEventListener('pointermove',event => {
  if (event.pointerId !== resizing) return;
  const rect = $('split').parentElement.getBoundingClientRect();
  resize((event.clientY - rect.top)/rect.height);
});
function release(event) {
  if (resizing === event.pointerId) resizing = null;
  if (event.pointerId !== hold?.id) return;
  clearTimeout(hold.timer);
  if (hold.active) pauseRun();
  hold = null;
}
document.addEventListener('pointerup',release);
document.addEventListener('pointercancel',release);
app.addEventListener('lostpointercapture',release);
app.addEventListener('input',e=>{ if (e.target.id==='scrub') seek(); });
document.addEventListener('click',event => {
  const btn = event.target.closest('button[data-act]');
  if (btn) act(btn);
  else if (event.target === sheet) {
    const rect = sheet.getBoundingClientRect();
    if (event.clientY<rect.top || event.clientY>rect.bottom || event.clientX<rect.left || event.clientX>rect.right) sheet.close();
  }
});
document.addEventListener('keydown',event => {
  if (event.repeat && ['Enter',' '].includes(event.key) && event.target.tagName==='BUTTON') event.preventDefault();
  if (sheet.open) return;
  if (event.key === 'Escape') back();
  if (event.target.id==='split' && ['ArrowUp','ArrowDown'].includes(event.key)) {
    event.preventDefault(); resize(split + (event.key==='ArrowUp'?-.05:.05));
  }
});
sheet.addEventListener('close',()=>{
  if (playButton && sheet.contains(playButton)) stopSound();
  if (!sheet.open) {sheet.innerHTML=''; sheet.style.top='';}
});
window.addEventListener('resize',()=>resize());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) run ? pauseRun() : stopSound();
});
window.addEventListener('pagehide',()=>{stopSound(); cancelAnimationFrame(frameId);});
reset(examples.walk);
render(location.hash === '#home' ? 'home' : 'ready');
