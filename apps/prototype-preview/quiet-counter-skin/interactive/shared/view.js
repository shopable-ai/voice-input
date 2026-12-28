'use strict';
// Static artwork and configuration. State changes never switch art frames.
const groups={themes:'skin', layouts:'layout', feedbackModes:'interaction'};
for (const [key,theme] of Object.entries(skins)) {
  const btn=document.createElement('button');
  btn.dataset.value=key;
  const icon=document.createElement('img');
  icon.src='art/'+theme.layers[0][0]+'.webp';
  icon.alt='';
  btn.append(icon,theme.short);
  $('themes').append(btn);
  $('skin').append(new Option(theme.short+' · '+theme.version,key));
}
function syncControls() {
  for(const [group,input] of Object.entries(groups)) {
    for(const b of $(group).children)b.setAttribute('aria-pressed',b.dataset.value===$(input).value);
  }
}
function paint() {
  const key=$('skin').value, theme=skins[key];
  phone.dataset.scene=key;
  phone.classList.toggle('night',!!theme.night);
  phone.style.setProperty('--tone',theme.accent);
  phone.style.setProperty('--floor',theme.floor);
  $('scene').replaceChildren(...theme.layers.map(([asset,y,h])=>{
    const img=new Image();
    img.alt='';
    img.draggable=false;
    img.style.top=y/844*100+'%';
    img.style.height=h/844*100+'%';
    img.src='art/'+asset+'.webp';
    img.onerror=()=>{$('artNote').textContent='缺少图片，请从完整解压目录打开。'};
    return img;
  }));
  $('name').textContent=theme.title;
  $('artNote').textContent=$('sourceNote').textContent=theme.version+' · '+theme.note;
  document.title='语链 · '+theme.title+' · 手势短音';
  syncControls();
}
for(const [group,input] of Object.entries(groups)) {
  for(const el of $(group).children)el.onclick=()=>{
    if (capture||drag||launcher||el.dataset.value===$(input).value)return;
    $(input).value=el.dataset.value;
    $(input).onchange();
  };
}
$('skin').onchange=paint;
$('layout').onchange=()=>setLayout($('layout').value);
$('interaction').onchange=()=>{
  gestureFeedback('configure');
  $('feedbackHint').textContent='';
  $('tryFeedback').hidden=$('interaction').value==='off';
  syncControls();
};
$('tryFeedback').onclick=()=>gestureFeedback('demo');
$('again').onclick=guide;
$('toPrefs').onclick=()=>tab(2);
$('replay').onclick=()=>{closeDrawer();guide()};
$('longToggle').onchange=()=>$('longCaption').checked=$('longToggle').checked;
$('longCaption').onchange=()=>$('longToggle').checked=$('longCaption').checked;
const longSample=[
  '傍晚去公园散步，等最后一束光照在树梢，再从河边的小路慢慢走回来。',
  '出门前先给窗台的茉莉浇一点水，今天有两朵花已经开了。',
  '回来的路上买一束小雏菊，放在书桌边那只白色的陶罐里。',
  '周末去海边，坐第一班渡船。海风有点凉，带一件薄外套。',
  '把相机架低一些，等海面起了细细的波纹，再留一张照片。',
  '退潮后，石滩旁会出现一条小径。走到最远处就可以看见灯塔。',
  '回程留一点空，不赶时间。到小镇的面包店吃刚烤好的盐面包。',
  '早晨醒来再决定下一站。',
  '穿过一座老桥，沿着有树荫的那条路往上走。山顶的小茶馆最早七点开门。',
  '站在半山腰，可以看见村口一小片橘红色的屋顶。远处的薄雾正在散去。',
  '下山走东边的石阶，有好几棵很大的樟树，旁边的长椅上可以歇脚。',
  '邮局门口有一个绿色的邮筒。带几张明信片，选一张寄给外婆。',
  '灯塔下面有一片背风的沙滩，潮水留下一条细细的白线。',
  '午后沿着老街散步。路过面包店的时候，买了一袋刚烤好的小饼干。',
  '回来的船上，身边的人把报纸折成小船，放在窗台上。',
  '在手帐最后一页记下这趟旅行，也留下几行空白给下次出发。',
  '天黑前收好相机。远处山顶的灯比昨天亮得早了一点。',
  '最后一天睡个好觉。回城之前先在车站旁边的小店里喝一碗热粥。'
].map(text=>({text}));
function toggleSample() {
  const on=!localDraft.includes(longSample[0]);
  if (on) localDraft.unshift(...longSample);
  else for(const item of longSample) {
    const i=localDraft.indexOf(item);
    if (i>=0)localDraft.splice(i,1);
  }
  if(phone.dataset.layout==='full')setLayout('split');
  showDraft();text.scrollTop=0;
  $('sample').textContent=on?'收起示例长稿':'试读长稿';
}
$('sample').onclick=toggleSample;
$('skin').value=Object.hasOwn(skins,params.get('theme'))?params.get('theme'):'front';
$('interaction').value=params.get('feedback')==='off'?'off':'wood';
$('tryFeedback').hidden=$('interaction').value==='off';
$('longCaption').checked=$('longToggle').checked=params.has('long');
paint();ready();
setLayout(['split','text'].includes(params.get('layout'))?params.get('layout'):'full');
showDraft();
if(params.get('sample')==='long')toggleSample();
if(params.has('guide'))guide();

// As in the fan preview, size only the translucent backing from the last two lines.
for(const box of [$('caption'),$('summary')]) {
  const fit=()=>{
    if(!box.textContent)return;
    const range=document.createRange();
    range.selectNodeContents(box.firstElementChild||box);
    // Keep real line breaks in the document, including trailing empty lines.
    // When the two-line peek starts on a blank line, centre its one visible line.
    const lines=[...range.getClientRects()].filter(r=>r.width>0).slice(-2);
    if(!lines.length)return;
    const lh=parseFloat(getComputedStyle(box).lineHeight),last=lines.at(-1);
    const one=lines.length===1||last.top-lines[0].top>lh*1.5;
    let empty=0;
    if(box.id==='summary'){
      const tail=box.firstElementChild;
      empty=Math.max(0,Math.round((tail.getBoundingClientRect().bottom-last.bottom)/lh));
      tail.style.translate=empty?'0 '+empty+'lh':'none';
    }
    box.classList.toggle('single-line',one&&(lines.length>1||empty>0));
    const widths=(one?[last]:lines).map(r=>r.width);
    box.style.setProperty('--words',Math.ceil(Math.max(0,...widths))+'px');
  };
  new MutationObserver(fit).observe(box,{childList:true,subtree:true,characterData:true});
  new ResizeObserver(fit).observe(box);
}
