
'use strict';
const $ = s => document.querySelector(s);
const app = $('#app');
const audio = $('#audio');
const devices = ['电脑', '平板', '手机'];
const paths = ['导入示例文件', '前台连续录', '松手续录'];
const guides = [
  ['已有录音可直接复盘。电脑上用 Audacity 导出整场 WAV，或先确认系统录音机能另存本地。', '练演讲时可边看幻灯片边讲。旧桌面端尚无整场回听，独立采集待验。', '逐段改稿时可用键盘分段，讲完整场会多两次停、两次续。'],
  ['iPad 可将语音备忘录存到「我的 iPad」。Pixel Tablet 可分享音频文件。先核对系统备份。', '适合边看稿边讲。示例只模拟前台，锁屏、切应用及播放示范音都可能打断。', '跟读时停下翻页。间隔单列，不能据此评价犹豫。'],
  ['演练已录好时只选这一份，先核对来源、权限和可用空间。', '适合限时陈述。点一次开始，讲完再停。原音先留在本机，转写可稍后做。', '适合逐段跟读。松手后可以查词，按下继续同一场。']
];
const roles = ['员工 → 主管', '创业者 → 投资人', '学生 → 教师'];
const aims = [
  ['请主管今天决定是否调人', '让主管知道进度与风险'],
  ['争取投资人安排下一次会谈', '说明资金如何换来可验证的结果'],
  ['复述本章，并说清结论的边界', '解释什么叫作上线']
];
const materials = ['《交班试点手记》· 第 2 章', '自拟演示稿 · 第 4 页', '未选材料', '无权使用材料'];
const refs = [
  ['第 1 段','门店用自己的账号完成第一次交班，记为上线。'],
  ['第 2 段','本周目标十家，已上线八家。两家待接口授权。上线只记首次交班，复用与付费未测。'],
  ['第 3 段','拟申请一名工程师支援两天。汇报人负责联调，周五复测，权限仍由对方开放。']
];
const slides = [
  ['指标栏','首次交班算上线。'], ['进展栏','目标十家，上线八家。'], ['排期栏','周五复测。']
];
const conditions = ['音频、台词与材料', '仅有文字', '无材料', '材料授权不足'];
const fresh = () => ({step:0, device:0, path:0, role:0, aim:0, material:0, textOnly:false, active:1, cue:4,
  retry:false, goal:'', round:1, carried:'', baseMaterial:0});
let s = fresh();
let stopAt = null;
const fmt = n => [Math.floor(n/60), Math.floor(n%60)].map(x=>String(x).padStart(2,'0')).join(':');
const range = i => s.textOnly ? `第 ${i+1} 句` : `${fmt(cues[i][0])}–${fmt(cues[i][1])}`;
const esc = x => x.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const action = (key,text,css='') => `<button class="${css}" data-action="${key}">${text}</button>`;
const choices = (key,items) => `<div class="group">${items.map((text,i)=>`<button data-${key}="${i}" aria-pressed="${s[key]===i}">${text}</button>`).join('')}</div>`;
const menu = (id,label,items,idx) => `<label>${label}<select id="${id}">${items.map((v,i)=>`<option ${i===idx?'selected':''} value="${i}">${v}</option>`).join('')}</select></label>`;
const heading = (title,intro,extra='') => `<div class="title"><div><h1 tabindex="-1">${title}</h1><p>${intro}</p></div>${extra}</div>`;
const next = (title,back='上一步') => `<div class="actions">${action('back',back)}${action('next',title,'primary')}</div>`;
const unavailable = () => s.material===2 ? '未选材料。只能说明讲了什么，不能核实数字或与原文是否一致。' : '材料授权不足。已隐藏原文及依赖它的核对结果，不导入或分享。';
function source(i) {
  if (s.material>1) return `<div class="paper">${unavailable()}</div>`;
  const [location,text] = (s.material===0?refs:slides)[i];
  return `<div class="paper" id="source"><strong>${materials[s.material]} · ${location}</strong>${text}<div class="small">自拟原文 · v1 · 仅本次对照</div></div>`;
}
function wave(interactive=false) {
  const start = cues[s.cue][0], end = cues[s.cue][1];
  const bars = peaks.map((p,i)=>{
    const h=Math.max(2,Math.round(65*Math.sqrt(p/100)));
    const active=interactive && i>=2*start && i<2*end;
    return `<rect x="${3*i}" y="${36-h/2}" width="2" height="${h}" fill="${active?'#efffaa':'#76b19f'}"/>`;
  });
  return `<div class="wave"><svg aria-hidden="true" viewBox="0 0 924 72" preserveAspectRatio="none">${bars.join('')}</svg>${interactive?`<div class="playhead" style="left:${100*start/154}%"></div><input type="range" aria-label="定位音频秒数" min="0" max="154" step="0.1" value="${start}">`:''}</div>`;
}
function prepare(){
  const pathNotes=['演示选中一份本地长录音','模拟一次开始、一次停止','模拟录三段，中间松手两次'];
  const lengths=['文件 02:34 · 实际历时未知','历时 02:34 · 中间无需操作','历时 02:40 · 另有 6 秒未录'];
  return heading('用哪台设备练习？','用同一场门店试点汇报，对比三种录法。')+`<div class="grid">
    <div class="card"><h2>练习设备</h2>${choices('device',devices)}<h3>录音方式</h3>
      <div class="choices">${paths.map((v,i)=>`<button class="choice" data-path="${i}" aria-pressed="${s.path===i}"><span>${v}<small>${pathNotes[i]}</small></span></button>`).join('')}</div>
      <p class="note">${guides[s.device][s.path]}</p></div>
    <div class="stack"><div class="tape"><div class="row"><span class="eyebrow">${devices[s.device]} · ${paths[s.path]}</span><span class="small">合成示例</span></div>
      <h2>一张交班单</h2><div class="big">02:34</div>${wave()}<p>${lengths[s.path]}</p><p class="small">${s.path===0?'本地 FLAC · 16 kHz 单声道 · 无法确认曾否暂停或剪辑':s.path===1?'60 秒时继续讲，停录后才分窗处理。':'每段都由你决定何时结束和继续。'}</p></div>
      <div class="card"><h3>先听原句，再决定改哪里</h3><p>试试把同一段话讲给主管和投资人听。数字没变，听众想做的决定会变。</p>${action('next','选择材料与目标 →','primary')}</div></div></div>`;
}
function setup(){
  return heading('这一遍讲给谁听？',`${devices[s.device]} · ${paths[s.path]} · 第 ${s.round} 轮 · 普通话示例`)+`<div class="grid"><section class="card"><h2>讲述者与听众</h2>${choices('role',roles)}${menu('aim','本次目标',aims[s.role],s.aim)}
    <div class="note"><strong>听众会问什么？</strong>${questions()[s.aim]}</div>
    ${s.carried?`<div class="paper"><strong>上轮选定的一处</strong>${esc(s.carried)}</div>`:''}
    <p class="small">${s.role===2?'按章复述，可换自己的说法。':'自由陈述，材料只用于核对主张。'}预设时限 3 分钟。切换听众不会改写台词。</p></section>
    <section class="card"><h2>拿什么来核对？</h2>${menu('material','参考材料',materials,s.material)}${source(1)}<p class="small">仅核对选段。数字相符也不能证明业务真实。页面不打开书库或真实文件。</p>
    ${next(s.path===0?'导入示例并复盘':'模拟录完并复盘')}</section></div>`;
}
function questions(){
  return [ ['需要我批准什么？调人后谁负责？','目标差多少？阻塞由谁解除？'], ['为什么值得再聊？下一次能验证什么？','想融多少？用在哪里？怎样判断有用？'], ['哪些结果已经观察到，哪些仍然未知？','什么动作才算上线？'] ][s.role];
}
// All review copy is authored against the fixed script. No scoring or inference.
function feedback(){
  const role=s.role, alt=s.aim===1;
  const delivery=s.textOnly ? '第十句才提出调人请求。只有文字，听不出停顿、语气或发音。' : '请求前预留了 4 秒静默。听听是否需要这段停顿。合成音不评语气或发音。';
  const expression=['表达',delivery,9,2,'在请求前试一次更短的停顿，再听哪版容易跟上。'];
  if(s.textOnly) expression[4]='把调人请求移到第一句。';
  const quality = s.material>1 ? '原句给出了目标与完成数。材料不可用，数字依据待核。' : s.material===1 ? '八家与演示稿相符。该页没有解释另外两家的阻塞，也没有付费证据。' : [
    '目标十家、已上线八家、两家待授权，都能在手记中核对。',
    '手记支持八家首次交班。它没有提供复用或付费证据，不能用上线数代替。',
    '八家与原文相符。复述时还要保留「首次」这个限定。'
  ][role];
  const content=['内容依据',quality,4,1,['说清差两家，以及谁能解除阻塞。','把已上线与愿付费分开说。','在八家后补上首次交班这个限定。'][role]];
  const fit = [
    alt?['差两家，已经指出依赖。再说明最迟何时需要开通权限。',6,1,'补一句最迟开通时间，未知就说明待确认。']:['已说负责人、人力和复测日。把这句移到开头，让主管先听到要批什么。',9,2,'第一句先请主管批准一名工程师支援两天。'],
    alt?['现有请求是借调人手。资金规模、用途和验证节点仍待说明。',9,2,'说明资金用途、验证节点和所需金额，未知处保留待定。']:['结尾提出继续观察，却没邀请对方再聊。补一个验证问题和会谈请求。',11,1,'结尾邀请下周复谈，带上复用记录并说明付费仍待验证。'],
    alt?['交代了第一次交班这个判断条件。再用一个反例解释。',3,0,'举例说明只登录为什么不算上线。']:['已区分首次使用和付费。用自己的话再解释为什么还要观察一周。',5,1,'用一句话说清首次交班不能证明复用。']
  ][role];
  return [expression,content,['目标相关性',...fit]];
}


function timing(){
  const manual=s.path===2;
  const label=['文件 02:34 · 现场历时未知','已录 02:34 · 历时 02:34','已录 02:34 · 历时 02:40'][s.path];
  const rows=manual ? '音轨分为 00:00–00:48、00:48–01:41、01:41–02:34 三段。模拟两次各松手 3 秒。未录间隔在连播时跳过，不计停顿。' : '四个请求覆盖 0–45、43–88、86–131、129–154 秒。相邻各重叠 2 秒，累计 160 秒，合并后原音仍为 154 秒。';
  return [`<section class="tape" id="tape"><div class="row"><span class="eyebrow">合成回听 · 音轨时间</span><span class="small">${label}</span></div>
    ${wave(true)}<div class="player">${action('play','播放此处')}${action('full','从头听')}<span id="clock">${fmt(cues[s.cue][0])} / 02:34</span></div>
    <p class="small">${['导入文件无法核实暂停或剪辑。','01:00 无需操作。切窗不停止采集。','两次松手共 6 秒，不在音轨内。'][s.path]} 拖动波形可定位。</p></section>`,
    `<div class="card"><details id="windows"><summary>${manual?'三段如何连播？':'60 秒之后，转写怎么办？'}</summary><p>${rows}</p>${manual?'':`<div class="note" id="network">${s.retry?'第二窗第 2 次完成。第 1 次迟到，已忽略。总处理量 205 秒，录音仍为 154 秒。第 5 句模拟转写漏了「权限」，需回听核对。':'模拟第二窗断网。原音可听，已联网也不自动重发。台词来自脚本。'}</div>${action('retry',s.retry?'重置断网示例':'模拟允许重试第二窗')}`}</details>
    <details id="transcript"><summary>逐句查看台词 · 12 句</summary>${transcript()}</details></div>`];
}
function transcript(){
  return cues.map((c,i)=>`<button data-cue="${i}" class="sentence" aria-pressed="${s.cue===i}"><span class="time">${range(i)}</span>${c[2]}</button>`).join('');
}
function evidence(){
  const current = feedback()[s.active];
  const selected = current[2]===s.cue;
  return `<section id="evidence" class="card" tabindex="-1"><div class="row"><h2>${selected?['表达与停顿','原句与材料','原句与目标'][s.active]:'查看台词'}</h2><span class="time">${range(s.cue)}</span></div>
    <blockquote>${cues[s.cue][2]}</blockquote>
    ${s.textOnly?'<p class="note">缺原音。无法回听或判断时长、停顿、语调和发音。</p>':`<div class="row">${action('clip',s.cue===9?'听停顿和请求':'听这一句')}<span class="small">${s.cue===9?'含 01:50–01:54 预置静默':'按句定位 · 合成语音'}</span></div>`}
    ${!selected?action('return','返回所选反馈'):s.active===0?'<p class="note">只供本人复核。实际效果需要听众确认。</p>':source(current[3])}
    <p class="small">${selected?(s.active===1?(s.material<2?'按本次选段核对。':'保留独立台词，暂停材料核对。'):'自定目标 · '+aims[s.role][s.aim]):'查看其他句子不会换掉下一轮目标。'}</p>
    ${action('feedback','回到建议 ↓','compact-nav')}</section>`;
}
function review(){
  const condition=s.textOnly?1:s.material===2?2:s.material===3?3:0;
  const notes=feedback();
  const [player,windows] = s.textOnly ? ['',''] : timing();
  return `<div class="review">${heading('一张交班单',`第 ${s.round} 轮 · ${devices[s.device]} · ${s.textOnly?'文字示例':paths[s.path]} · 固定台词`,menu('condition','证据条件',conditions,condition))}
    ${action('feedback','切换听众，查看建议 ↓','compact-nav')}<div class="grid"><div class="stack" id="listen">${player}${evidence()}
    ${s.textOnly?`<section class="card"><details id="transcript"><summary>逐句查看台词 · 12 句</summary>${transcript()}</details></section>`:windows}</div>
    <div class="stack"><section class="card"><h2>换个听众看这段话</h2>${s.carried?`<p class="paper"><strong>这遍想改</strong>${esc(s.carried)}</p>`:''}${choices('role',roles)}${menu('aim','本次目标',aims[s.role],s.aim)}
    <div class="remarks">${notes.map(([name,text,cue],i)=>`<button class="remark" data-remark="${i}" aria-pressed="${i===s.active}"><strong>${name}</strong><span>${text}</span><small>${range(cue)} · 查看依据 →</small></button>`).join('')}</div>
    <p class="small">人工编写的反馈示例。切换听众只会更换问题和建议。${s.round>1?'本轮沿用示例，不能比较进步。':''}</p></section>
    <section class="card"><div class="note"><strong>下一轮只改一处</strong>${notes[s.active][4]}</div>${next('改一处，再练 →','改材料')}</section></div></div></div>`;
}
function again(){
  const note=feedback()[s.active];
  return heading('再练之前，先改一句',`${roles[s.role]} · ${aims[s.role][s.aim]}`)+`<div class="grid"><section class="card"><h2>第 ${s.round} 轮 · ${range(note[2])}</h2><blockquote>${cues[note[2]][2]}</blockquote><p class="note">${note[1]}</p></section>
    <section class="card"><h2>第 ${s.round+1} 轮</h2><label>下一遍要做的事<textarea id="goal" maxlength="120" rows="3">${esc(s.goal)}</textarea></label><p class="small">可以改成自己的说法。只在当前页面保留。下一轮仍使用同一段示例，不会开麦。</p>
    ${next('带入下一轮','返回复盘')}</section></div>`;
}
function render(focus){
  audio.pause(); stopAt=null;
  $('#status').textContent='';
  $('#steps').innerHTML=['设备','目标','复盘','再练'].map((v,i)=>`<li ${s.step===i?'aria-current="step"':''}><b>${i+1}</b>${v}</li>`).join('');
  app.innerHTML = [prepare,setup,review,again][s.step]();
  if(s.step===2&&!s.textOnly) audio.currentTime=cues[s.cue][0];
  if(focus==='page') { window.scrollTo(0,0);$('h1').focus({preventScroll:true}); }
  else if(focus){
    const field=$(focus);
    field?.focus({preventScroll:true});
    if(field && (field.getBoundingClientRect().top<0||field.getBoundingClientRect().bottom>innerHeight)) field.scrollIntoView({block:'center'});
  }
}
function selectEvidence(i){
  s.active=i; s.cue=feedback()[i][2];
  render('#evidence');
}
function play(clip){
  if(!audio.paused && clip===null) {audio.pause();return;}
  if(clip===true){audio.currentTime=s.cue===9?110:cues[s.cue][0];stopAt=cues[s.cue][1];}
  if(clip===false){audio.currentTime=0;stopAt=null;}
  if(clip===null && stopAt && audio.currentTime>=stopAt)stopAt=null;
  audio.play().catch(e=>{if(e.name!=='AbortError') $('#status').textContent='示例音频不可播放。可切换到仅有文字。';});
}
function progress(){
  if(!$('#clock'))return;
  const t=audio.currentTime;
  $('#clock').textContent=fmt(t)+' / 02:34';
  $('.playhead').style.left=(t/154*100)+'%';
  $('.wave input').value=t;
  $('[data-action="play"]').textContent=audio.paused?'播放此处':'暂停';
  if(stopAt!==null && t>=stopAt){audio.pause();stopAt=null;}
}
for(const name of ['timeupdate','pause','play','seeked','ended']) audio.addEventListener(name,progress);
app.addEventListener('input',e=>{
  if(e.target.matches('.wave input')) {stopAt=null;audio.currentTime=Number(e.target.value);progress();}
  if(e.target.id==='goal') {s.goal=e.target.value;$('[data-action="next"]').disabled=!s.goal.trim();}
});
app.addEventListener('change',e=>{
  const el=e.target;
  if(!el.matches('select'))return;
  const value=Number(el.value);
  if(el.id==='condition'){
    s.textOnly=value===1;
    if(value===2||value===3)s.material=value;
    else if(value===0)s.material=s.baseMaterial;
  }else if(el.id==='aim'){
    s.aim=value;s.active=2;s.cue=feedback()[2][2];
  }else if(el.id==='material') {s.material=value;if(value<2)s.baseMaterial=value;s.textOnly=false;}
  render('#'+el.id);
});
document.addEventListener('click',e=>{
  const b=e.target.closest('button'); if(!b)return;
  const d=b.dataset;
  if('role' in d){
    if(s.role===Number(d.role))return;
    s.role=Number(d.role);s.aim=0;s.cue=feedback()[s.active][2];
    render('[data-role="'+d.role+'"]');return;
  }
  for(const key of ['device','path']) if(key in d){
    s[key]=Number(d[key]);s.retry=false;
    render('[data-'+key+'="'+d[key]+'"]');return;
  }
  if('cue' in d){s.cue=Number(d.cue);render('#evidence');return;}
  if('remark' in d){selectEvidence(Number(d.remark));return;}
  switch(d.action){
    case 'reset': s=fresh();break;
    case 'play': return play(null);
    case 'full': return play(false);
    case 'clip': return play(true);
    case 'feedback': {
      const field=$('[data-role][aria-pressed="true"]');
      field.scrollIntoView({block:'start'});field.focus({preventScroll:true});return;
    }
    case 'return': return selectEvidence(s.active);
    case 'retry':
      s.retry=!s.retry;render();$('#windows').open=true;$('[data-action="retry"]').focus();return;
    case 'back': s.step--;if(s.step===1)s.textOnly=false;break;
    case 'next':
      if(s.step===3){
        if(!s.goal.trim())return;
        s.carried=s.goal.trim();s.round++;s.step=1;s.retry=false;s.textOnly=false;
      }else{
        if(s.step===2)s.goal=feedback()[s.active][4];
        s.step++;
      }
      break;
    default:return;
  }
  render('page');
});
render();
