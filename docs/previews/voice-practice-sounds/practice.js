'use strict';
// All course text and clip names are local constants. No transcriptions or scores.
const lessons = [
  {
    id: 'san',
    type: '声母',
    topic: '平舌与翘舌',
    focus: 's / sh',
    words: ['三', '山'],
    sounds: ['sān', 'shān'],
    tip: '读 s 时舌尖靠下齿，读 sh 时舌尖稍向上翘。',
    line: '山上有三棵树。',
    gloss: 'Shān shàng yǒu sān kē shù.',
    prompt: '用「三」和「山」说说你眼前的风景。',
    ask: '你听到的是几棵树？树在哪里？',
    retry: '把「山上」和「三棵」分开读，再连成一句。',
  },
  {
    id: 'lan',
    type: '韵母',
    topic: '前鼻音与后鼻音',
    focus: 'an / ang',
    words: ['蓝', '狼'],
    sounds: ['lán', 'láng'],
    tip: '收 an 时舌尖抵上齿龈，收 ang 时舌后部抬起。',
    line: '蓝天下有一只狼。',
    gloss: 'Lán tiān xià yǒu yì zhī láng.',
    prompt: '用「蓝」和「狼」讲一个故事的开头。',
    ask: '你听到的是一种颜色，还是一只动物？各在哪儿？',
    retry: '慢读「蓝天」和「一只狼」，留意收尾时舌头的位置。',
  },
  {
    id: 'li',
    type: '声调',
    topic: '二声与四声',
    focus: 'lí / lì',
    words: ['梨', '栗'],
    sounds: ['lí', 'lì'],
    tip: '听音高的方向。梨往上扬，栗从高处往下降。',
    line: '梨和栗子都在篮子里。',
    gloss: 'Lí hé lìzi dōu zài lánzi lǐ.',
    prompt: '用「梨」和「栗子」说一说你想买什么。',
    ask: '篮子里有哪两样东西？再念一遍给我听。',
    retry: '先读「梨」，手向上划。再读「栗」，手向下划。',
  },
  {
    id: 'ship',
    type: '元音',
    topic: '元音对比',
    focus: '/ɪ/ 与 /iː/',
    words: ['ship', 'sheep'],
    sounds: ['/ʃɪp/', '/ʃiːp/'],
    tip: '读 sheep 时舌位更高，嘴角稍展开。也听听音色的差别。',
    line: 'I see a sheep on the ship.',
    gloss: '我看见船上有一只羊。',
    prompt: '用 ship 和 sheep 说一句话，让人听出谁在船上。',
    ask: '小羊在哪里？你听到哪个词是船？',
    retry: '先读 ship，再读 sheep。交换顺序，请同伴指出哪个是小羊。',
  },
  {
    id: 'light',
    type: '辅音',
    topic: '开头的辅音',
    focus: '/l/ 与 /r/',
    words: ['light', 'right'],
    sounds: ['/laɪt/', '/raɪt/'],
    tip: '读 light 时舌尖轻触上齿龈，读 right 时舌尖不碰上腭。',
    line: 'The light is on the right.',
    gloss: '灯在右边。',
    prompt: '用 light 和 right 告诉朋友灯在哪儿。',
    ask: '灯在哪一边？用手指一指。',
    retry: '先轻读两个词的开头，再把它们放回句子里。',
  },
  {
    id: 'teen',
    type: '重音',
    topic: '数字重音',
    focus: '13 / 30',
    words: ['thirteen', 'thirty'],
    sounds: ['/θɝːˈtiːn/', '/ˈθɝː.t̬i/'],
    tip: '单读 thirteen 常重读后半，thirty 重读开头。也听听末尾有没有 n。',
    line: 'Thirteen birds and thirty bees.',
    gloss: '十三只鸟，三十只蜜蜂。',
    prompt: '用 thirteen 和 thirty 描述两组不同的事物。',
    ask: '两种动物各有多少只？把听到的数字写出来。',
    retry: '单读数字时，在重读音节拍一下手。换到句子里再听一次。',
  },
];
const icons = {
  sound: 'M3 9h4l5-4v14l-5-4H3z M16 9q3 3 0 6m3-9q6 6 0 12',
  play: 'M7 5v14l12-7Z',
  mic: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0M12 18v4m-3 0h6',
  stop: 'M6 6h12v12H6z',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  headphones:
    'M3 15v-3a9 9 0 0 1 18 0v3M3 14a2 2 0 0 1 2-2h2v8H5a2 2 0 0 1-2-2zm18 0a2 2 0 0 0-2-2h-2v8h2a2 2 0 0 0 2-2z',
  people:
    'M14 20v-1a6 5 0 0 0-12 0v1M8 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M16 4a3.5 3.5 0 0 1 0 7m1 3q5 1 5 6',
  check: 'M4 12l5 5L20 6',
  close: 'M5 5l14 14M5 19 19 5',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  retry: 'M3 11a9 9 0 1 1 2 7M3 5v6h6',
  next: 'm9 6 6 6-6 6',
  lock: 'M5 10h14v11H5zm3 0V7a4 4 0 1 1 8 0v3m-4 5v2',
  book: 'M12 6c-3-2-6-2-10-1v14q5-2 10 1 5-3 10-1V5q-6-2-10 1v14',
  message: 'M21 10a8 8 0 0 1-8 8H9l-6 3 1-6a9 9 0 1 1 17-5Z',
};
const icon = (key) =>
  `<svg aria-hidden="true" class="icon" viewBox="0 0 24 24"><path d="${icons[key]}"/></svg>`;
const el = (id) => document.getElementById(id);
const button = (act, label, attrs = '') => `<button data-act="${act}" ${attrs}>${label}</button>`;
const pressed = (on) => `aria-pressed="${on}"`;
const current = (i, j) => `data-index="${i}" ${pressed(i === j)}`;
const notice = (text) => {
  el('status').textContent = text;
};
const player = el('player');
const dialog = el('dialog');
const names = ['普通话', '英语'];
const reviews = ['想再练一次', '能听出差别了', '想请人听听'];
const freshQuiz = () => ({ key: Math.floor(Math.random() * 2), heard: false, pick: null });
const fresh = () =>
  lessons.map(() => ({
    quiz: freshQuiz(),
    tries: 0,
    hits: 0,
    modes: [
      { clips: [], review: null },
      { clips: [], review: null },
    ],
  }));
let data = fresh(),
  idx = 0,
  step = 0,
  role = 0;
let methods = [1, 1]; // independent of target language
let capture = null;
const lesson = () => lessons[idx];
const state = () => data[idx];
const lang = () => Math.floor(idx / 3);
const activeMode = () => state().modes[methods[lang()]];
const clip = (n) => `audio/${lesson().id}-${n}.wav`;

function render() {
  const item = lesson();
  const start = lang() * 3;
  el('language').innerHTML = names.map((name, i) => button('lang', name, current(i, lang()))).join('');
  el('coach').innerHTML = icon('people') + '陪练卡';
  el('clear').innerHTML = icon('trash');
  const rows = lessons.slice(start, start + 3).map((row, i) => {
    const done = data[start + i].tries > 0;
    return button(
      'lesson',
      `<span class="num">${done ? icon('check') : '0' + (i + 1)}</span><span>${row.type}<small>${row.focus}</small></span>${icon('next')}`,
      current(start + i, idx),
    );
  });
  const count = data.slice(start, start + 3).filter((row) => row.tries).length;
  el('syllabus').innerHTML =
    `<div class="row"><h2>练习目录</h2><small>已听辨 ${count} / 3</small></div><div class="lessons">${rows.join('')}</div>`;
  el('method').innerHTML =
    '<h2>开口方式</h2>' +
    ['第一语言', '第二语言']
      .map((name, i) =>
        button(
          'method',
          `${icon(i ? 'book' : 'message')}<span>${name}<small>${i ? '照着例句跟读' : '试着自己造句'}</small></span><i></i>`,
          current(i, methods[lang()]),
        ),
      )
      .join('');
  el('lesson').className = lang() ? 'sea' : 'hill';
  el('lesson').innerHTML =
    `<h2>${item.type}练习 <b>·</b> ${item.topic}</h2><div class="words ${lang() ? 'english' : ''}">${item.words
      .map((w, i) =>
        button(
          'word',
          `<small>${item.sounds[i]}</small><strong>${w}</strong>${icon('sound')}`,
          `data-index="${i}" aria-label="听示范 ${w}"`,
        ),
      )
      .join('<em></em>')}</div><p>${item.tip}</p>`;
  el('steps').innerHTML = ['听音辨别', '开口练习']
    .map((name, i) => button('step', icon(i ? 'mic' : 'headphones') + name, current(i, step)))
    .join('');
  paintTask();
}

function paintTask() {
  notice('');
  el('task').innerHTML = step ? speakView() : quizView();
}
function quizView() {
  const { quiz: q, tries, hits } = state();
  const item = lesson();
  const answered = q.pick !== null;
  const wave = [5, 10, 18, 9, 14, 24, 30, 17, 12, 20, 26, 16, 7, 14, 20, 11, 6];
  return `<div class="row question"><h3>你听到了哪个${lang() ? '词' : '字'}？</h3><small>${tries ? '听辨答对 ' + hits + ' / ' + tries : '先听再选'}</small></div>
    <div class="playline">${button('question', icon('play') + `<svg class="wave" aria-hidden="true" viewBox="0 0 102 32">${wave.map((v, i) => `<path d="M${3 + i * 6} ${16 - v / 2}v${v}"/>`).join('')}</svg>` + (q.heard ? '再听一遍' : '播放题音'), 'class="primary"')}</div>
    <div class="answers">${item.words
      .map((w, i) => {
        const status = !answered ? '' : i === q.key ? 'right' : i === q.pick ? 'wrong' : '';
        return button(
          'answer',
          `<strong>${w}</strong><small>${item.sounds[i]}</small>${status ? icon(status === 'right' ? 'check' : 'close') : ''}`,
          `data-index="${i}" class="${status}" ${!q.heard || answered ? 'disabled' : ''}`,
        );
      })
      .join('')}</div>
    ${answered ? `<div class="outcome"><p role="status">${q.pick === q.key ? '答对了！' : '再听听，'}这一题是「${item.words[q.key]}」。</p><div>${button('again', icon('retry') + '再来一题') + button('speak', '去开口练习' + icon('arrow'), 'class="primary"')}</div></div>` : ''}`;
}
function speakView() {
  const { clips, review } = activeMode();
  const item = lesson(),
    repeat = methods[lang()];
  const prompt = repeat
    ? `<div class="prompt"><h3>${item.line}</h3><p>${item.gloss}</p>${button('line', icon('sound') + '听例句', 'class="plain"')}</div>`
    : `<div class="prompt"><h3>${item.prompt}</h3><p>试试不看例句，让同伴复述你说的两个词。</p></div>`;
  const takes = clips
    .map(
      (take, i) =>
        `<div class="take">${button('take', icon('play') + '录音 ' + take.order + ' · ' + take.seconds + ' 秒', `data-index="${i}"`)}${button('remove', icon('trash'), `class="plain" data-index="${i}" aria-label="删除录音 ${take.order}"`)}</div>`,
    )
    .join('');
  const control = capture
    ? button('stop', icon('stop') + (capture.rec ? '停止录音' : '取消开麦'), 'class="stop"')
    : clips.length === 2
      ? ''
      : button('record', icon('mic') + (clips.length ? '再录一遍' : '开始录音'), 'class="primary"');
  return `${prompt}<div class="recording">${takes}${control}</div>
    <p class="note" id="micHint">${capture ? (capture.rec ? '录音中，最多 15 秒' : '等待浏览器授权…') : clips.length === 2 ? '对比两遍，先删掉一遍就能再录。' : '每遍限 15 秒 · 仅本页回听，刷新即清空。也可不开麦直接练。'}</p>
    <div class="self"><strong>自己听完觉得</strong><div>${reviews.map((r, i) => button('review', r, current(i, review))).join('')}</div></div>
    ${review === null ? '' : `<p class="next">${item.retry}</p>${button('coach', icon('people') + '预览陪练卡', 'class="plain"')}`}`;
}

// Each action cancels the previous player. Only a completed question unlocks its choices.
let playing = null;
function silence() {
  if (!playing) return;
  player.onended = player.onerror = null;
  player.pause();
  player.removeAttribute('src');
  player.load();
  playing?.classList.remove('playing');
  playing = null;
}
function play(btn, url, after) {
  playing = btn;
  btn.classList.add('playing');
  const failed = () => {
    if (playing !== btn) return;
    silence();
    notice('没有播完。请检查示范音文件或浏览器的声音权限后再试。');
  };
  player.onended = () => {
    silence();
    after?.();
  };
  player.onerror = failed;
  player.src = url;
  player.play().catch((e) => {
    if (e.name !== 'AbortError') failed();
  });
}
function release(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}
function dispose(row) {
  row.modes.forEach((m) => m.clips.forEach((t) => URL.revokeObjectURL(t.url)));
}
function discard() {
  if (!capture) return;
  const pending = capture;
  capture = null;
  clearInterval(pending.timer);
  if (pending.rec?.state === 'recording') pending.rec.stop();
  release(pending.stream);
}
function stopTake() {
  const session = capture;
  if (!session) return;
  if (!session.rec) {
    discard();
    paintTask();
    return;
  }
  if (session.rec.state !== 'recording') return;
  session.elapsed = performance.now() - session.start;
  clearInterval(session.timer);
  session.rec.stop();
  release(session.stream);
}
async function record() {
  if (capture || activeMode().clips.length >= 2) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    notice('本页无法开麦。请在支持录音的浏览器用 localhost 或 HTTPS 打开，或直接跟读。');
    return;
  }
  const session = (capture = {});
  paintTask();
  function fail() {
    if (session !== capture) return;
    discard();
    paintTask();
    notice('未取得可用录音。请检查麦克风和权限，也可以直接开口练。');
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    if (session !== capture) {
      release(stream);
      return;
    }
    session.stream = stream;
    const rec = (session.rec = new MediaRecorder(stream));
    const pieces = [];
    stream.getAudioTracks()[0].onended = fail;
    rec.onerror = fail;
    rec.ondataavailable = (e) => {
      if (e.data.size) pieces.push(e.data);
    };
    rec.onstop = () => {
      if (session !== capture) return;
      if (!session.elapsed || !pieces.length) {
        fail();
        return;
      }
      capture = null;
      if (session.elapsed < 350) {
        paintTask();
        notice('这次太短了，请再读一遍。');
        return;
      }
      const clips = activeMode().clips;
      const order = (clips.at(-1)?.order || 0) + 1;
      const url = URL.createObjectURL(new Blob(pieces, { type: rec.mimeType || pieces[0].type }));
      clips.push({ url, order, seconds: (session.elapsed / 1000).toFixed(1) });
      activeMode().review = null;
      paintTask();
    };
    rec.start();
    session.start = performance.now();
    paintTask();
    el('task').querySelector('[data-act="stop"]').focus({ preventScroll: true });
    session.timer = setInterval(() => {
      const left = 15000 - (performance.now() - session.start);
      if (left <= 0) stopTake();
      else el('micHint').textContent = `录音中，${Math.ceil(left / 1000)} 秒后自动停止`;
    }, 100);
  } catch {
    fail();
  }
}

function openDialog(title, content) {
  dialog.innerHTML = `<div class="row"><h2 id="dialogTitle">${title}</h2>${button('close', icon('close'), 'class="plain" aria-label="关闭"')}</div>${content}`;
  if (!dialog.open) dialog.showModal();
}
function showCard() {
  const item = lesson(),
    { tries, hits } = state(),
    { review } = activeMode();
  const tabs = ['家长', '老师'].map((r, i) => button('role', r, current(i, role))).join('');
  openDialog(
    '陪练卡',
    `<p>只展示这组练习的文字。可与对方一起看，关掉卡片后回到个人练习。</p>
    <div class="roles">${tabs}</div>
    <div class="summary"><small>${names[lang()]} · ${item.type}</small><h3>${item.words.join(' / ')}</h3>
    <p>听辨 · ${tries ? '答对 ' + hits + ' / ' + tries + ' 题' : '还没作答'}</p><p>学生自评 · ${reviews[review] || '未选择'}</p></div>
    <h3>${role ? '下次课堂可以试试' : '一起练一句'}</h3><p>${role ? item.retry : methods[lang()] ? item.ask : '先听孩子造句，再复述你听见的两个词，请孩子确认。'}</p>
    <p class="note">听辨只记录选词结果，不能判断发音。卡片不含录音，没有发送。</p>${button('close', '回到练习', 'class="primary"')}`,
  );
}
function reset() {
  silence();
  discard();
  data.forEach(dispose);
  data = fresh();
  idx = step = role = 0;
  methods = [1, 1];
  dialog.close();
  render();
}
function navigate(index, stage) {
  idx = index;
  step = stage;
  render();
}
document.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn || btn.disabled) return;
  const act = btn.dataset.act,
    n = Number(btn.dataset.index);
  const row = state(),
    q = row.quiz,
    mode = activeMode();
  if (capture && act !== 'stop') {
    notice('请先停止录音或取消开麦。');
    return;
  }
  const replay = playing === btn;
  silence();
  notice('');
  if (replay) return;
  switch (act) {
    case 'lang':
      if (lang() !== n) navigate(n * 3, 0);
      break;
    case 'lesson':
      if (n !== idx) navigate(n, 0);
      break;
    case 'method':
      methods[lang()] = n;
      navigate(idx, 1);
      if (matchMedia('(max-width: 800px)').matches) el('steps').scrollIntoView({ block: 'start' });
      break;
    case 'word':
      play(btn, clip(n));
      break;
    case 'step':
      navigate(idx, n);
      break;
    case 'question':
      play(btn, clip(q.key), () => {
        if (q.heard) return;
        q.heard = true;
        paintTask();
        el('task').querySelector('[data-act="question"]').focus({ preventScroll: true });
      });
      break;
    case 'answer':
      if (!q.heard || q.pick !== null) break;
      q.pick = n;
      row.tries++;
      if (n === q.key) row.hits++;
      render();
      break;
    case 'again':
      row.quiz = freshQuiz();
      paintTask();
      el('task').querySelector('[data-act="question"]').focus();
      break;
    case 'speak':
      navigate(idx, 1);
      break;
    case 'line':
      play(btn, clip(2));
      break;
    case 'record':
      record();
      break;
    case 'stop':
      stopTake();
      break;
    case 'take':
      play(btn, mode.clips[n].url);
      break;
    case 'remove':
      URL.revokeObjectURL(mode.clips.splice(n, 1)[0].url);
      mode.review = null;
      paintTask();
      break;
    case 'review':
      mode.review = mode.review === n ? null : n;
      paintTask();
      break;
    case 'coach':
      role = 0;
      showCard();
      break;
    case 'role':
      role = n;
      showCard();
      dialog.querySelector('[aria-pressed="true"]').focus();
      break;
    case 'close':
      dialog.close();
      break;
    case 'clear':
      openDialog(
        '清空本页？',
        '<p>本次所有录音、答题记录和自评都会一起清除。</p>' +
          button('close', '保留') +
          button('confirm', '清空', 'class="stop"'),
      );
      break;
    case 'confirm':
      reset();
      break;
  }
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  silence();
  if (capture) {
    discard();
    paintTask();
    notice('页面已切走，本次录音已取消。');
  }
});
window.addEventListener('pagehide', reset);
render();
