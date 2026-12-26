'use strict';
// Only synthetic audio. Original cue IDs follow the passage when a sentence moves.
const $ = id => document.getElementById(id);
const audio = $('audio');
const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const clock = sec => [Math.floor(sec / 60), Math.floor(sec % 60)].map(n => String(n).padStart(2, '0')).join(':');
const times = (a,b) => clock(a) + '–' + clock(b);
const files = {base:'../voice-practice-long/sample.flac', move:'manager.flac', near:'adjacent.flac', invite:'investor.flac'};
const lastLine = '下周五，我会带来八家门店的记录，分清哪些反复使用，哪些只试过一次，再决定是否扩大试点。您愿意那天花二十分钟一起看吗？';
const edits = {
  base:['原版','按原有顺序讲完。'],
  move:['把请求移到开头','只移动第 10 句。听听现在是否知道要批什么。'],
  near:['让限制紧跟请求','在提前版上，只把第 8 句放到请求后面。听听会不会误以为调人就够了。'],
  invite:['把结尾改成复谈邀请','只重写末句。保留观察复用的计划，约定带什么、何时再谈、谈多久。']
};
const roles = {
  manager:['主管','听完开头，能否说出今天要做的决定？','先听前 30 秒','还要等什么？谁负责下一步？',0,30],
  investor:['投资人','听完结尾，能否说出下一步约定？','先听最后 15 秒','哪些结果已有依据？还有什么没得到验证？',139,154]
};
const materials = {book:'《交班试点手记》v1',slide:'演示稿 v1 · 第 4 页',conflict:'手记版本冲突',none:'没有参考材料',denied:'撤回材料授权'};
const devices = {
  phone:['手机在手边','前台录完整场，停下就能回听。识别可稍后按需进行。'],
  desktop:['电脑 · 已有本地录音','核对本地文件能否选取和解码。无需把声音搬到手机。'],
  pad:['平板 · 已有本地录音','先查文件是否在本机。若讲稿会播放声音，核对原录音是否中断。'],
  text:['只有逐句文字','只看文字和材料。缺少声音，不能核对时长、停顿、发音或语气。']
};
const lines = [
  '门店用自己的账号完成第一次交班，记为上线。',
  '本周目标十家，已上线八家。两家待接口授权。上线只记首次交班，复用与付费未测。',
  '拟申请一名工程师支援两天。汇报人负责联调，周五复测，权限仍由对方开放。'
];
function fresh(){return {page:'setup',role:'manager',device:'phone',material:'book',cut:[],pos:0,gaps:0,
  take:'base',blind:false,notes:{},decision:'',goal:''};}
let s = fresh();
const investor = () => s.role === 'investor';
const isText = () => s.device === 'text';
const role = () => roles[s.role];
const btn = (act,label,cl='',extra='') => `<button class="${cl}" data-act="${act}" ${extra}>${label}</button>`;
const pick = (id,label,list,val) => `<label>${label}<select id="${id}">${Object.entries(list).map(([k,v])=>
  `<option value="${k}" ${k===val?'selected':''}>${Array.isArray(v)?v[0]:v}</option>`).join('')}</select></label>`;
const head = (step,title,desc) => `<div class="kicker">${step}</div><h1 tabindex="-1">${title}</h1><p class="lede">${desc}</p>`;
const tabs = () => `<div class="tabs" role="group" aria-label="选择听众">${Object.entries(roles).map(([k,v])=>
  btn('role',v[0],'',`data-key="${k}" aria-pressed="${k===s.role}"`)).join('')}</div>`;
function about(){
  if(isText())return '逐句文字 · 无音频';
  if(s.device!=='phone')return '预置文件 02:34 · 现场历时、暂停与剪辑未知';
  return `模拟历时 ${clock(154+s.gaps)} · 原音 02:34${s.cut.length?' · 未录 '+s.gaps+' 秒':''}`;
}
function setup(){return `
  ${head('01 &nbsp; / &nbsp; 选一个问题','讲完以后，对方知道要做什么吗？','用同一段交班试点汇报，练一次有明确目的的表达。')}
  <div class="grid"><section class="intro">
    <div class="kicker">这次讲给谁听</div>${tabs()}
    <h2>${role()[1]}</h2>
    <p>${isText()?'先看原句，再决定只改哪一句。':role()[2]+'，写下你记住的意思。听完全场，再核对有没有遗漏。'}</p>
    <div class="actions">${btn('start',isText()?'看原句':'开始练习','primary')}
      ${!isText()?btn('blind','随机听一版','ghost'):''}</div>
    ${!isText()?'<p class="small">第一次听这个故事？随机试听会先藏起改动，写完两次复述再揭晓。</p>':''}
  </section><section class="stack">
    <h2>${isText()?'案例文字':'练习样例 · 02:34'}</h2>
    ${pick('device','手边的设备和素材',devices,s.device)}
    <p class="hint">${devices[s.device][1]}${s.device==='phone'?'':isText()?'':'这里只模拟选取预置文件。'}</p>
    ${pick('material','核对依据 · 自拟',materials,s.material)}
    ${s.device==='phone'?btn('pace','试试自己松手、续录','plain link'):''}
  </section></div>`;}
function pace(){
  const paused=s.pos>0 && !s.running;
  return head('模拟录音 &nbsp; / &nbsp; 不开麦','由你决定在哪里停。','拖到想停的位置再松手，或用方向键选时间并点停。可一次滑过一分钟。')+`
  <section class="stack"><div class="row"><b>${paused?'已停麦 · 模拟':'前台采集中 · 模拟'}</b><span>已封存 ${clock(s.pos)} · 未录 ${s.gaps} 秒</span></div>
  ${s.cut.length?`<ol>${s.cut.map(([t,g])=>`<li>原音 ${clock(t)} 后松手 · ${g} 秒未录，不能判为犹豫</li>`).join('')}</ol>`:''}
  ${paused?`<label>模拟松手间隔<select id="gap"><option value="3">3 秒</option><option value="8">8 秒</option><option value="20">20 秒</option></select></label>${btn('resume','续录','primary')}`:
    `<label>讲到 <output id="moment">${clock(s.pos)}</output><input type="range" id="pace" min="${s.pos}" max="154" value="${s.pos}"></label>
    <div class="actions">${btn('pause','点停本段','','disabled id="stop"')}${btn('end','讲到结尾并停麦','primary')}</div>`}
  <div>${btn('home','放弃模拟，回到准备','plain')}</div></section>`;
}
// Each piece starts on the original file axis and maps to one point on the edited axis.
const layouts = {move:[[114,126,0],[0,114,12],[126,154,126]],near:[[114,126,0],[86,101,12],[0,86,27],[101,114,113],[126,154,126]]};
function located(i,take){
  const [a,b,text]=cues[i];
  const [from,,at]=(layouts[take]||[[0,154,0]]).find(([x,y])=>a>=x && b<=y);
  return [a-from+at,b-from+at,take==='invite'&&i===11?lastLine:text];
}
function clip(i,caption,take='base'){
  const [a,b]=located(i,take);
  return isText()?`<span class="stamp">${caption}</span>`:btn('clip',`▶ &nbsp;${times(a,b)} &nbsp; ${caption}`,'stamp',`data-i="${i}" data-take="${take}"`);
}
function deck(){return `<div class="deck">
  <div class="row"><b id="span"></b><span id="read" class="mono"></span></div>
  <div class="playrow">${btn('play','播放','listen','id="play"')}<input aria-label="播放位置" type="range" id="seek" min="0" max="154" step="0.01" value="0"></div>
  </div>`;}
let region,frame;
function stop(){cancelAnimationFrame(frame); audio.pause();}
function selectAudio(take,a,b,title){
  stop(); region={a,b,take};
  if(audio.getAttribute('src')!==files[take]) audio.setAttribute('src',files[take]);
  audio.currentTime=a;
  $('span').textContent=title+' · '+times(a,b);
  Object.assign($('seek'),{min:a,max:b,value:a});sync();
}
function sync(){
  if(!region||!$('seek'))return;
  const t=Math.min(region.b,Math.max(region.a,audio.currentTime));
  $('seek').value=t; $('read').textContent=clock(t);
  $('play').textContent=audio.paused?'播放':'暂停';
  if(!audio.paused && t>=region.b){stop();audio.currentTime=region.b;}
}
function tick(){sync();if(!audio.paused)frame=requestAnimationFrame(tick);}
function play(){
  if(audio.currentTime>=region.b-.02||audio.currentTime<region.a)audio.currentTime=region.a;
  audio.play().catch(e=>{if(e.name!=='AbortError')$('message').textContent='无法播放合成音频，请检查本地文件和浏览器的 FLAC 支持。';});
}
audio.onplay=()=>{cancelAnimationFrame(frame);tick();};
audio.onpause=audio.ontimeupdate=audio.onloadedmetadata=sync;
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
function noteKey(){return s.role+'-'+s.take+'-'+s.page;}
function listen(){
  const full=s.page==='whole';
  const [audience,,short,second]=role();
  const val=s.notes[noteKey()]||'';
  const label=s.blind?'随机试听':s.take==='base'?'第一遍':'改后试听';
  return head('02 &nbsp; / &nbsp; '+label+' · '+audience,full?'听完整场，你的理解变了吗？':short+'。',
    full?'先听完再作答。保留不确定的地方，不必猜。':'先不看逐字稿。站在听众的位置，用自己的话复述。')+`
    <section class="stack narrow">${deck()}<p class="hint">${about()} · 合成语音</p>
    <label>${full?'对方希望你做什么？'+(s.blind?'你怎么理解其中的理由和条件？':second):'你听到对方希望你做什么？'}
      <textarea autocomplete="off" id="answer" rows="3" maxlength="320" placeholder="用一句话写下来，也可以写没听清。">${esc(val)}</textarea></label>
    <div class="row">${btn('unclear','没听出明确请求','plain link')}
      ${btn('note',full?'核对原话':'接着听全场','primary',val.trim()?'':'disabled')}</div>
    <p class="small">笔记只供自己核对。可拖动播放位置，页面不会判定你已听完。</p></section>`;
}
function notes(take){
  const group=s.role+'-'+take+'-';
  return s.notes[group+'whole']?`<div class="notebook"><b>${edits[take][0]} · 你的复述</b>
    <p>${investor()?'结尾':'开头'}　${esc(s.notes[group+'snippet'])}</p><p>整场　${esc(s.notes[group+'whole'])}</p></div>`:
    '<p class="hint">这个听众和版本还没有两次复述。看过原句后再听属练习。</p>';
}
function source(){
  const name=materials[s.material];
  if(s.material==='book')return `<h3>${name} · 第 2 章</h3>${lines.map((line,i)=>`<p class="source"><b>第 ${i+1} 段</b>　${line}</p>`).join('')}
  <p class="hint">第 2 段只支持首次交班。第 3 段是申请，不能当成批准。手记只供核对措辞，未独立查实业务。</p>`;
  if(s.material==='slide')return `<h3>${name} · 进展栏</h3><p class="source">目标十家，上线八家。</p><p class="hint">这页只能核数量。对定义、阻塞、复用、付费和授权状态都保留判断。</p>`;
  return `<p class="warn">${({conflict:'v1 与 v2 的数量不一致，须选定版本并重核位置。',denied:'材料授权已撤回，隐藏摘录和相关判断。',none:'没有选择材料。'})[s.material]}只看说了什么，不能证实所述数字。</p>`;
}
function transcript(take){
  const order=cues.map((_,i)=>i).sort((i,j)=>located(i,take)[0]-located(j,take)[0]);
  return `<details><summary>逐句核对 · ${edits[take][0]}的 12 句台词</summary>${order.map(i=>`<p>${clip(i,'原句号 '+(i+1),take)}<br>${esc(located(i,take)[2])}</p>`).join('')}</details>`;
}
function evidence(){
  const last=investor()?11:9;
  const question=investor()?'八家上线，值得再谈吗？':'八家上线，今天要批什么？';
  const decision=investor()?'结尾说要观察复用，却没提出下一次会谈。请听第 12 句。':'原稿到第 10 句才提出人手、时长和责任。第 8 句说明，即使调人也还要等权限。';
  const hint=investor()?'第 6 句说复用和付费还没有答案。要约下一次见面，先说明届时能拿出什么。':'第 5 句给了差额和阻塞。它能解释为什么还差两家，不能替你提出请求。';
  return head('03 &nbsp; / &nbsp; 核对原版',question,'同一句话，换个听众。以下是人工设计的核对问题，允许不同意。')+`
    <section class="stack"><div class="row">${tabs()}${isText()?'':btn('full','听完整场','plain link')}</div>
    ${isText()?'<p class="warn">只有文字 · 隐去时间、停顿和声音判断</p>':deck()}
    <div class="grid evidence"><div class="stack">
      <h3>说了什么</h3><blockquote id="quote">${cues[4][2]}</blockquote>
      <div>${clip(4,'第 5 句')} ${clip(5,'第 6 句')}</div>
      <p>${hint}</p>${pick('material','更换核对依据',materials,s.material)}<div id="sources">${source()}</div>
    </div><div class="stack"><h3>听众还需要什么</h3>
      <p>${decision}</p><blockquote>${cues[last][2]}</blockquote>
      <div>${investor()?'':clip(7,'第 8 句')+' '}${clip(last,'第 '+(last+1)+' 句')}</div>
      ${isText()?'':`<div>${btn('pauseClip',investor()?'▶ &nbsp;01:50–02:06 &nbsp; 另一个请求 · 调人':'▶ &nbsp;01:50–02:06 &nbsp; 听停顿和请求','stamp')}
        <p class="hint">${investor()?'这句请主管调人。若只记住了它，再听结尾，找找有没有对投资人的邀请。':'预留了 4 秒静默。听起来像结束了吗？单凭静默长度不能判断犹豫。'}</p></div>${notes('base')}`}
      <div class="actions">${!isText()?btn('edit',investor()?'试改最后一句':'试把请求提前','primary'):''}${btn('write','自己定一处改动',isText()?'primary':'ghost')}</div>
      ${!isText()&&!s.notes[s.role+'-base-whole']?btn('original','用这个听众再听原版','plain link'):''}
    </div></div>${transcript('base')}</section>`;
}
function finding(take){
  if(take==='invite')return '提出了下周五用二十分钟看复用记录的邀请。日期和邀请都是拟议说法。听懂邀请与值得复谈分开判断，身份、意愿与结果仍待核。';
  if(take==='near')return '开头说完请求就解释外部权限。提前讲条件是否让人听懂了风险，还是反而不懂在说哪个项目？';
  if(take==='move')return '请求提前了，权限限制却在后面。若听众以为批准调人就能上线，这一改法仍有问题。';
  return investor()?'只说观察和决定是否扩围，没有复谈邀请。':'请求在第 10 句。第 8 句先说明即使调人也要等权限。';
}
function compare(){
  const t=s.take, inv=investor(), ref=t==='near'?'move':'base';
  const key=inv?11:9;
  const compareSide=take=>`<div class="stack"><h3>${edits[take][0]}</h3><div>${clip(key,inv?'结尾':'请求',take)} ${inv?clip(5,'未知项',take):clip(7,'限制',take)}</div>
    <blockquote>${located(key,take)[2]}</blockquote>${notes(take)}${btn('version','听这版全场','ghost',`data-take="${take}"`)}</div>`;
  return head('04 &nbsp; / &nbsp; '+(s.blind?'揭晓版本':'听改动'),'这次听到了什么？',
    '刚才听的是「'+edits[t][0]+'」。'+finding(t))+`
    <section class="stack">${deck()}<div class="${s.blind?'single':'grid'} evidence">${s.blind?'':compareSide(ref)}${compareSide(t)}</div>
    <p class="hint">${inv?'原版与复谈版只在末句不同。新提议和合成读法都变了。':'提前版只移动第 10 句。紧邻版再移动第 8 句。两版的预留静默都移至 02:02–02:06。'} 这些是合成对照，不能据此判定讲者有进步。</p>
    ${transcript(t)}${s.blind?`<p>本轮只看一版。再次试听会有记忆影响。刷新清空笔记。</p>${btn('review','回原版查依据','primary')}`:`
    <div class="row"><h3>${inv?'听懂了下一步，也知道还有什么待验证吗？':'能说对请求，也知道加人不能替代授权吗？'}</h3>
      ${t==='move'?btn('adjacent','再试一次，让限制紧跟请求','ghost'):''}</div>
    <div class="actions">${['两点都清楚','仍有误解','暂时听不出'].map((x,i)=>btn('judge',x,'',`data-n="${i}" aria-pressed="${s.decision===x}"`)).join('')}</div>
    <div class="actions">${btn('write','定下次练习目标','primary')}${btn('review','回原版查依据','plain')}</div>`}</section>`;
}
function goal(){
  const sample=investor()?'保留哪些数据还不知道，最后只提一次有时间和依据的复谈邀请。':'把需要批准的事和仍需外部授权的条件放在一起。';
  return head('再练 &nbsp; / &nbsp; '+role()[0],'下一遍，你只想改哪里？',s.decision?'你对这次改动的判断是「'+s.decision+'」。':'可以驳回示例建议，自己定一个目标。')+`
    <section class="narrow stack"><label>下一遍的一个动作<textarea autocomplete="off" rows="3" id="goal" maxlength="240" placeholder="例如，${sample}">${esc(s.goal)}</textarea></label>
    <p class="hint">${sample} 这只是参考，你写的话不会自动生成语音。</p>
    <div class="actions">${btn('practice','不看原稿再讲一次','primary',s.goal.trim()?'':'disabled')}${btn('review','回原版查依据','plain')}</div></section>`;
}
function practice(){return head('第 2 轮 &nbsp; / &nbsp; 自主练习','讲给'+role()[0]+'听',role()[1])+`
  <section class="narrow stack"><h3>这次只改一处</h3><blockquote>${esc(s.goal)}</blockquote>
    <p>先试着说一遍改动的地方，再从头讲完整场。这里不会开麦，也没有录下新一轮。</p>
    <details><summary>讲完再看 · 怎样复核</summary><p>${role()[3]} 不看提示能复述出来吗？自查仅作笔记，听众是否听懂仍未知。</p></details>
    <div class="actions">${btn('write','修改目标','ghost')}${btn('reset','清空并结束','primary')}</div></section>`;}

function render(page,focus){
  stop();region=null;s.page=page;$('message').textContent='';
  $('app').innerHTML=({setup,pace,snippet:listen,whole:listen,evidence,compare,goal,practice})[page]();
  if($('seek')){
    const [,,action,,a,b]=role();
    if(page==='snippet')selectAudio(s.take,a,b,action);
    else if(page==='whole')selectAudio(s.take,0,154,'整场');
    else if(page==='evidence')selectAudio('base',48,61,'第 5 句');
    else selectAudio(s.take,a,b,edits[s.take][0]);
  }
  if(focus){document.querySelector(focus)?.focus({preventScroll:true});}
  else{document.querySelector('h1').focus({preventScroll:true});window.scrollTo(0,0);}
}
function begin(take,blind=false){
  s.blind=blind;s.take=take;s.decision='';s.goal='';
  for(const part of ['snippet','whole'])delete s.notes[s.role+'-'+take+'-'+part];
  render(isText()?'evidence':'snippet');
}
function seal(){
  if(!$('pace')||Number($('pace').value)===s.pos)return;
  s.pos=Number($('pace').value);s.running=false;
  if(s.pos===154)begin('base');else render('pace');
}
function hear(take,start,end,label){
  selectAudio(take,start,end,label);play();
  const deck=document.querySelector('.deck');
  if(deck.getBoundingClientRect().top<0)deck.scrollIntoView({block:'center'});
}
document.addEventListener('click',event=>{
  const target=event.target.closest('button');if(!target)return;
  const {act,key,take,i}=target.dataset;
  switch(act){
    case 'reset':s=fresh();audio.removeAttribute('src');audio.load();render('setup');break;
    case 'home':s.cut=[];s.pos=0;s.gaps=0;render('setup');break;
    case 'role':
      if(s.role===key)return;
      s.role=key;s.goal='';s.decision='';render(s.page,'[aria-pressed="true"]');break;
    case 'start':case 'original':begin('base');break;
    case 'blind':{
      const options=investor()?['base','invite']:['base','move','near'];
      begin(options[Math.floor(Math.random()*options.length)],true);break;
    }
    case 'pace':s.running=true;render('pace');break;
    case 'end':$('pace').value=154;seal();break;
    case 'pause':seal();break;
    case 'resume':{
      const gap=Number($('gap').value);s.cut.push([s.pos,gap]);s.gaps+=gap;s.running=true;render('pace');break;
    }
    case 'play':if(audio.paused)play();else stop();break;
    case 'unclear':$('answer').value='没听出明确请求';$('answer').dispatchEvent(new Event('input',{bubbles:true}));$('answer').focus();break;
    case 'note':{
      const answer=$('answer').value.trim();if(!answer)return;
      s.notes[noteKey()]=answer;
      render(s.page==='snippet'?'whole':s.blind||s.take!=='base'?'compare':'evidence');break;
    }
    case 'clip':{
      const [a,b]=located(Number(i),take);hear(take,a,b,edits[take][0]+' · 原第 '+(+i+1)+' 句');break;
    }
    case 'full':hear('base',0,154,'原版');break;
    case 'version':hear(take,0,154,edits[take][0]);break;
    case 'pauseClip':hear('base',110,126,'停顿与调人请求');break;
    case 'edit':begin(investor()?'invite':'move');break;
    case 'adjacent':begin('near');break;
    case 'review':s.take='base';s.blind=false;render('evidence');break;
    case 'judge':
      s.decision=target.textContent;
      for(const b of document.querySelectorAll('[data-act="judge"]'))b.setAttribute('aria-pressed',String(target===b));break;
    case 'write':render('goal');break;
    case 'practice':if(s.goal.trim())render('practice');break;
  }
});
document.addEventListener('change',({target})=>{
  if(target.id==='device'){s.device=target.value;render('setup','#device');}
  if(target.id==='material'){
    s.material=target.value;
    if($('sources'))$('sources').innerHTML=source();
  }
});
document.addEventListener('pointerup',e=>{if(e.target.id==='pace')seal();});
document.addEventListener('input',({target})=>{
  const v=target.value;
  if(target.id==='seek'){audio.currentTime=Number(v);sync();}
  if(target.id==='answer')document.querySelector('[data-act="note"]').disabled=!v.trim();
  if(target.id==='goal'){s.goal=v;document.querySelector('[data-act="practice"]').disabled=!v.trim();}
  if(target.id==='pace'){$('moment').textContent=clock(Number(v));$('stop').disabled=Number(v)===s.pos;}
});
render('setup');
