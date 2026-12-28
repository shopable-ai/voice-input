// Real React Native Web views + isolated development controller. No production services.
const { chromium } = require('playwright');
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const html=process.argv[2], out=process.argv[3], origin=process.env.VOICE_WEB_ORIGIN;
assert.equal(new URL(origin).hostname,'127.0.0.1');
const digest=require('node:crypto').createHash('sha256').update(fs.readFileSync(html)).digest('hex');
const combined=process.argv[4]==='--combined';
assert.equal(digest,combined?'4df889ba5dc8686039c44cb8d8a6eda6c5bba5c40dda4a309ad075632caecdc2':
  'bc78803c59e8fb429f607211ce88bee721a9243fc324bb7567042874a6e338c4');
fs.mkdirSync(out,{recursive:true});
const report={digest,views:{},differences:[]};
const save=()=>fs.writeFileSync(path.join(out,'pairs.json'),JSON.stringify(report,null,2));
async function run(browser,ref,width,height){
 const page=await browser.newPage({viewport:{width,height},locale:'zh-CN'});
 page.setDefaultTimeout(5800);
 await page.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.protocol==='file:'||u.protocol==='data:')return r.continue();
   if(u.origin!==origin||ref)return r.abort();
   if(u.pathname.includes('discovery.json'))return r.fulfill({json:{version:1,candidates:[],services:[]}});
   if(u.pathname.startsWith('/voice-input/'))return r.fulfill({contentType:'application/json',body:'null'});
   if(u.pathname==='/__voice_refinement/mac96')return r.fulfill({status:404,json:{error:'not-found'}});
   return r.request().method()==='GET'?r.continue():r.abort();
 });
 if(!ref)await page.addInitScript(()=>{
  navigator.mediaDevices.getUserMedia=()=>{throw Error('mic forbidden')};
  window.__voiceInputUiTest={start(update){update({phase:'recording',message:'录音中',text:'回来的路上，去花店'})},finish(){}};
 });
 const selectors={phone:['local','cloud-local'],computer:['computer','cloud-computer'],more:['more','cloud-more'],settings:['settings','cloud-settings'],tap:['tap','voice-tap'],label:['state','voice-tap-label'],grip:['divider','draft-splitter'],full:['divider','cloud-layout'],mic:['hold','gesture-handle'],caption:['caption','voice-transcript-caption'],draft:['draft','draft-content'],outcome:['choice','cloud-outcome'],choice:['choice','gesture-candidate'],stop:['tap','hands-free']};
 const get=k=>ref?page.locator('#'+selectors[k][0]):page.getByTestId(selectors[k][1]);
 const click=k=>get(k).click();
 const center=async k=>{const b=await get(k).boundingBox();return [b.x+b.width/2,b.y+b.height/2]};
 const variant=ref?'html':'app';
 const shot=async (layout,state)=>{
  await page.waitForTimeout(235);
  const name=width+'-'+layout+'-'+state;
  const view=await page.evaluate(({selectors,ref})=>{
   const map={};
   for(const [key,pair] of Object.entries(selectors)){
    const all=[...document.querySelectorAll(ref?'#'+pair[0]:'[data-testid="'+pair[1]+'"]')];
    map[key]=all.map(el=>{
     const b=el.getBoundingClientRect();
     return {visible:!!(b.width&&b.height&&el.checkVisibility({opacityProperty:true,visibilityProperty:true})),name:el.getAttribute('aria-label'),text:el.innerText.trim().slice(0,70),
      selected:el.getAttribute('aria-pressed'),disabled:el.matches(':disabled,[aria-disabled=true]'),
      box:[(b.x+b.width/2)/innerWidth,(b.y+b.height/2)/innerHeight,b.width/innerWidth,b.height/innerHeight].map(v=>+v.toFixed(4))};
    });
   }
   map.buttons=[...document.querySelectorAll('button,[role=button]')].filter(e=>e.checkVisibility({opacityProperty:true,visibilityProperty:true})).map(e=>e.getAttribute('aria-label')||e.innerText.slice(0,32));
   map.bars=document.querySelectorAll(ref?'#tap rect':'[data-testid^=wave-bar-]').length;
   map.sparks=document.querySelectorAll(ref?'#sparks > *':'[data-testid^=orb-spark-]').length;
   map.extraGear=document.querySelectorAll('[data-testid=voice-settings]').length;
   return map;
  },{selectors,ref});
  const pair=report.views[name]??={};pair[variant]=view;save();
  await page.screenshot({path:path.join(out,name+'-'+variant+'.png')});
  if(combined&&state==='idle'){
    const keys=['settings','more','phone','computer'];
    const positions=keys.map(k=>view[k][0].box[0]);
    assert(positions.every((v,i)=>i===0||v>positions[i-1]));
    assert(positions[1]<.5&&positions[2]>.5);
    assert.equal(view.settings.length,1);
  }
  if(ref)return;
  assert.equal(view.extraGear,0);
  for(const k of ['phone','computer','more','settings',layout==='split'?'grip':'full','mic']){
   assert.equal(view[k].length,1,k);
   const a=view[k][0],b=pair.html[k][0];
   if(a.visible!==b.visible||a.box.some((v,i)=>Math.abs(v-b.box[i])>.05))report.differences.push([name,k,a.box,b.box]);
  }
  if(state==='menu')return;
  if(layout==='split'&&state!=='released')assert.equal(view.draft[0].text,'');
  if(['idle','cancelled','released'].includes(state)){
   assert.equal(view.tap.length,1);assert.equal(view.tap[0].visible,true);
   assert.equal(view.label[0].text,'轻点录音');assert.ok(view.label[0].visible);
   assert.equal(view.bars,8);assert.equal(view.sparks,14);
   assert.ok(view.tap[0].box[1]+view.tap[0].box[3]/2<=1);
   assert.equal(view.settings.length,1);assert.ok(!view.caption.some(e=>e.visible&&e.text),JSON.stringify(view.caption));
  }
  if(state==='cancelled')assert.equal(view.outcome[0]?.text,'已取消本段');
  if(state==='hold'||state==='h3'){
   assert.equal(view.tap.length,0);assert.ok(view.caption.some(e=>e.visible&&e.text));
   if(state==='h3')assert.match(view.choice[0].text,/H3/);
  }
 };
 try{
 await page.goto(ref?pathToFileURL(html).href+'?layout=split':origin,{timeout:60000});
 await get('more').waitFor();await click('phone');
 if(ref){await click('more');await page.click('#editItem');await page.fill('#draftSource','');await page.click('#saveEdit');}
 for(const layout of ['split','full']){
  if(layout==='full')await click('grip');
  await shot(layout,'idle');
  await click('more');await shot(layout,'menu');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(320);
  const [x,y]=await center('mic');await page.mouse.move(x,y);await page.mouse.down();
  await page.waitForTimeout(1210);await shot(layout,'hold');
  await page.mouse.move(x+49,y);await shot(layout,'h3');
  await page.mouse.move(x,y-96);await page.waitForTimeout(190);await page.mouse.up();await shot(layout,'cancelled');
  await click('tap');await get('stop').waitFor();await shot(layout,'handsfree');
  await click('stop');await shot(layout,'released');
 }
 }finally{await page.close()}
}
(async()=>{const browser=await chromium.launch({args:['--mute-audio']});try{
 for(const [w,h] of [[393,851],[320,640]])for(const ref of [true,false])await run(browser,ref,w,h);
 report.complete=true;
}finally{save();await browser.close()}})();
