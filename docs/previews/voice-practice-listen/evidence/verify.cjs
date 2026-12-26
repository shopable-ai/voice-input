'use strict';
// Run from a local checkout. PREVIEW_BATCH names a new, never reused shots/ subdirectory.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const root = resolve(__dirname, '..');
const url = file => pathToFileURL(resolve(root, file)).href;
const sizes = [['desktop',1280,900], ['tablet',820,1180], ['mobile',390,844], ['compact',320,568]];
const tracks = { base:'../voice-practice-long/sample.flac', move:'manager.flac', near:'adjacent.flac', invite:'investor.flac' };
const titles = { base:'原版', move:'把请求移到开头', near:'让限制紧跟请求', invite:'把结尾改成复谈邀请' };
const assets = ['study.html','practice.js','style.css','../voice-practice-long/fixture.js',...Object.values(tracks)];
const fingerprint = () => assets.map(f => createHash('sha256').update(readFileSync(resolve(root,f))).digest('hex').slice(0,12)+' '+f).join('\n');
const batch = process.env.PREVIEW_BATCH;
const pick = {
  desktop:['setup','evidence','move','near','invite'],
  tablet:['file','conflict','investor','blind-investor-whole','blind-reveal'],
  mobile:['pace','gap','denied','invite','practice'],
  compact:['blind-first','blind-whole','blind-manager-reveal','text','near','reset']
};
const act = name => '[data-act="'+name+'"]';
const time = t => [Math.floor(t/60), t%60].map(x => String(x).padStart(2,'0')).join(':');
const request = '我负责联调，请今天批准一名工程师支援两天，周五复测。';
const progress = '本周目标是十家门店上线，目前已有八家。还有两家在等接口权限。';
const invitation = '您愿意那天花二十分钟一起看吗？';

async function test(browser,label,width,height,images) {
  const context = await browser.newContext({
    viewport:{width,height}, offline:true, hasTouch:label!=='desktop', serviceWorkers:'block'
  });
  try {
    await context.addInitScript(() => {
      window.micCalls = 0;
      Object.defineProperty(navigator,'mediaDevices',{value:{
        getUserMedia(){window.micCalls++; throw Error('unexpected microphone access');}
      }});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const errors = [], decoded = new Set(), seen = [];
    page.on('pageerror',e => errors.push(e.message));
    page.on('console',m => {if(m.type()==='error') errors.push(m.text());});
    page.on('websocket',() => errors.push('WebSocket'));
    context.on('request',r => {if(!r.url().startsWith('file:')) errors.push('non-file request');});
    const $ = sel => page.locator(sel);
    const body = () => $('#app').innerText();
    const see = async (text,sel='#app') => assert.ok((await $(sel).innerText()).includes(text),sel+' missing '+text);
    const none = async sel => assert.equal(await $(sel).count(),0,sel);
    const check = async step => {
      assert.deepEqual(errors,[],step);
      const state = await page.evaluate(() => [
        document.documentElement.scrollWidth-innerWidth,window.micCalls,localStorage.length,
        sessionStorage.length,document.cookie,document.getElementById('message').textContent
      ]);
      assert.deepEqual(state,[0,0,0,0,'',''],label+' '+step);
    };
    const shot = async name => {
      if(!pick[label].includes(name))return;
      await check(name);
      if(images){
        await page.evaluate(()=>window.scrollTo(0,0));
        images.set(label+'-'+name+'.png',await page.screenshot({fullPage:true}));
      }
      seen.push(name);
    };
    const click = async sel => {await $(sel).click();await check(sel);};
    const go = name => click(act(name));
    const role = key => click('[data-key="'+key+'"]');
    const choose = async (id,key) => {await $('#'+id).selectOption(key);await check(id+'='+key);};
    const reset = async () => {
      await click((await $('#app [data-act="reset"]').count()?'#app ':'header ')+act('reset'));
      await see('讲完以后');
      assert.equal(await $('#device').inputValue(),'phone');
      assert.equal(await $('#material').inputValue(),'book');
      assert.equal(await $('[data-key="manager"]').getAttribute('aria-pressed'),'true');
      assert.equal(await $('#audio').getAttribute('src'),null);
      assert.ok(await $('#audio').evaluate(a => a.paused));
      await none('textarea, .notebook, #seek');
    };

    // Use the displayed controls for seeking. Wait for actual muted FLAC playback at each location.
    const region = async (take,a,b) => {
      assert.equal(await $('#audio').getAttribute('src'),tracks[take]);
      assert.deepEqual(await $('#seek').evaluate(el=>[+el.min,+el.max]),[a,b]);
      await see(time(a)+'–'+time(b),'#span');
    };
    const advancing = async (take,t) => {
      await page.waitForFunction(({src,t})=>{
        const el=document.getElementById('audio');
        return el.currentSrc===src && el.muted && !el.paused && !el.seeking &&
          el.readyState>=2 && el.duration===154 && el.currentTime>t+.03 && el.currentTime<t+2;
      },{src:url(tracks[take]),t});
      decoded.add(take);
    };
    const seek = async t => {
      await $('#seek').evaluate((el,t)=>{
        el.value=t;
        el.dispatchEvent(new Event('input',{bubbles:true}));
      },t);
      await page.waitForFunction(t=>{
        const el=document.getElementById('audio');
        return !el.seeking && Math.abs(el.currentTime-t)<0.03;
      },t);
    };
    const listen = async (take,a,b,cross=false) => {
      await region(take,a,b);
      await go('play');await advancing(take,a);await go('play');
      if(cross){
        await seek(59.84);
        await go('play');await advancing(take,60);await go('play');
        await see('01:00','#read');
      }
    };
    const clip = async (take,n,a,b,scope='.evidence') => {
      const sel=scope+' [data-take="'+take+'"][data-i="'+(n-1)+'"]';
      await see(time(a)+'–'+time(b),sel);
      await click(sel);await region(take,a,b);await advancing(take,a);await go('play');
    };
    const answer = async text => {
      assert.equal(await $('#answer').inputValue(),'');
      assert.ok(await $(act('note')).isDisabled());
      await $('#answer').fill('   ');
      assert.ok(await $(act('note')).isDisabled());
      await $('#answer').fill(text);await go('note');
    };
    const record = async (take,first,all,inv=false) => {
      await listen(take,inv?139:0,inv?154:30);
      await answer(first);
      await listen(take,0,154,true);
      await answer(all);
      const notes=await $('.notebook').last().innerText();
      for(const value of [titles[take],first,all])assert.ok(notes.includes(value),value);
    };
    const transcript = async (take,a,b) => {
      await click('summary');
      assert.equal(await $('details [data-act="clip"]').count(),12);
      await clip(take,5,a,b,'details');
      await click('summary');
    };
    const noSource = async (material,hint) => {
      await choose('material',material);
      await see(hint,'#sources');await see('不能证实所述数字','#sources');
      await none('#sources .source,#sources h3');
      assert.doesNotMatch(await body(),/复用与付费未测|申请，不能当成批准/);
      await see(progress,'#quote');
    };

    await page.goto(url('study.html'));
    await $('#audio').evaluate(el=>{el.muted=true;});
    await check('setup');await shot('setup');
    // Start with the default phone. Check one spoken claim against several different sources.
    await go('start');
    await see('模拟历时 02:34');
    const mgrFirst='只听到门店交班，还不清楚要批什么。';
    const mgrAll='今天批一名工程师支援两天，权限仍要等对方开放。';
    await record('base',mgrFirst,mgrAll);
    await see(progress,'#quote');await see(request);await see('第 2 章','#sources');
    assert.equal(await $('#sources .source').count(),3);
    await shot('evidence');
    await clip('base',5,48,61);
    await seek(59.85);await go('play');await advancing('base',60);
    await page.waitForFunction(()=>{
      const el=document.getElementById('audio');
      return el.paused && Math.abs(el.currentTime-61)<.03;
    });
    await clip('base',6,61,74);await clip('base',8,86,101);await clip('base',10,114,126);
    await go('pauseClip');await region('base',110,126);await advancing('base',110);await go('play');
    await choose('material','slide');
    await see('第 4 页','#sources');await see('目标十家，上线八家。','#sources');
    assert.equal(await $('#sources .source').count(),1);
    await noSource('conflict','v1 与 v2');await shot('conflict');
    await noSource('none','没有选择材料');
    await noSource('denied','材料授权已撤回');await shot('denied');
    await choose('material','book');await see('复用与付费未测','#sources');

    // The two rearrangements keep the original cue IDs but move their useful replay points.
    await go('edit');
    const early='开头就听到要调一人两天。';
    await record('move',early,'还需要对方给权限，周五再测。');
    assert.ok((await $('.notebook').first().innerText()).includes(mgrFirst));
    await see('02:02–02:06');
    await shot('move');
    await clip('move',10,0,12);await clip('move',8,98,113);
    await transcript('move',60,73);
    await go('adjacent');
    await record('near','人手和外部授权都要有。','现在才明白这是交班试点的事。');
    await see(early);assert.ok(!(await body()).includes(mgrFirst));
    await shot('near');
    await clip('near',10,0,12);await clip('near',8,12,27);
    await transcript('near',75,88);
    await click('[data-n="1"]');await go('write');await see('仍有误解');
    await $('#goal').fill('主管专用目标');await go('review');

    // Same words, different listener. Original and edited answers must not leak across roles.
    await role('investor');await none('.notebook');
    await see(progress,'#quote');await see('没提出下一次会谈');
    await go('write');assert.equal(await $('#goal').inputValue(),'');
    assert.ok(!(await body()).includes('仍有误解'));await go('review');
    await go('original');
    const invFirst='只说继续观察，没有约见面。';
    await record('base',invFirst,'听到八家首次交班，复用和付费都还不知道。',true);
    await see('另一个请求 · 调人',act('pauseClip'));
    await see('这句请主管调人',act('pauseClip')+' + .hint');
    await see('对投资人的邀请',act('pauseClip')+' + .hint');
    await shot('investor');
    await go('pauseClip');await region('base',110,126);await advancing('base',110);
    await see('调人请求','#span');await go('play');
    await clip('base',12,139,154);
    await role('manager');await see(mgrAll);assert.ok(!(await body()).includes(invFirst));
    await role('investor');await see(invFirst);assert.ok(!(await body()).includes(mgrAll));
    await go('edit');
    await record('invite','下周五一起看二十分钟。','看八家的复用记录，付费仍待核实。',true);
    await see(invitation);await see(invFirst);await shot('invite');
    await clip('invite',6,61,74);await clip('invite',12,139,154);
    await transcript('invite',48,61);
    await click('[data-n="2"]');await go('write');await see('暂时听不出');
    await $('#goal').fill('  ');assert.ok(await $(act('practice')).isDisabled());
    const userGoal='最后只提一次邀请，说明要一起看哪份记录。';
    await $('#goal').fill(userGoal);await go('practice');
    await see('讲给投资人听');await see(userGoal,'blockquote');await see('没有录下新一轮');
    await none('#seek, .notebook');await shot('practice');
    await reset();
    assert.deepEqual([...decoded].sort(),Object.keys(tracks).sort());

    for(const [device,hint] of [['desktop','无需把声音搬到手机'],['pad','核对原录音是否中断']]){
      await choose('device',device);await see(hint);await none(act('pace'));
      await go('start');await see('现场历时、暂停与剪辑未知');
      if(device==='pad')await shot('file');
      await listen('base',0,30);await go('unclear');await go('note');
      await see('预置文件');await answer('整场还有授权条件。');
      await see('没听出明确请求','.notebook');await reset();
    }
    await choose('device','text');await none(act('blind')+', '+act('pace'));await go('start');
    await see('只有文字');await see(progress);
    const textCues = async numbers => {
      // Count only cue rows; the next paragraph may independently cite the same sentence.
      const rows=await $('.evidence > .stack > div:has(> .stamp)').allInnerTexts();
      assert.deepEqual(rows.map(row=>row.trim().replace(/\s+/g,' ')),
        [numbers.slice(0,2),numbers.slice(2)].map(ns=>ns.map(n=>'第 '+n+' 句').join(' ')));
    };
    await textCues([5,6,8,10]);
    await role('investor');await textCues([5,6,12]);await shot('text');
    await click('summary');
    assert.deepEqual(await $('details .stamp').allTextContents(),
      Array.from({length:12},(_,i)=>'原句号 '+(i+1)));
    assert.doesNotMatch(await body(),/\d\d:\d\d|4 秒静默/);
    await none('#seek, #answer, .notebook, [data-act="clip"], [data-act="edit"]');
    assert.equal(await $('#audio').getAttribute('src'),null);
    await reset();

    // A real pointer release at a chosen location, then a keyboard stop at 100 seconds.
    await go('pace');
    assert.ok(await $('#stop').isDisabled());
    const bar=$('#pace');
    await bar.scrollIntoViewIfNeeded();
    const rect=await bar.boundingBox();
    const firstTime=label==='desktop'?67:label==='tablet'?69:label==='mobile'?73:77;
    await page.mouse.move(rect.x+7,rect.y+rect.height/2);await page.mouse.down();
    await page.mouse.move(rect.x+8+(rect.width-16)*firstTime/154,rect.y+rect.height/2,{steps:6});
    const cut=+(await bar.inputValue());
    await page.mouse.up();
    assert.ok(Math.abs(cut-firstTime)<=1);
    await see('已封存 '+time(cut));
    await choose('gap','8');await shot('pace');await go('resume');
    await see('原音 '+time(cut)+' 后松手');await see('8 秒未录，不能判为犹豫');
    assert.equal(await bar.getAttribute('min'),String(cut));
    for(let i=cut;i<100;i++)await bar.press('ArrowRight');
    await see('01:40','#moment');await go('pause');await choose('gap','20');await go('resume');
    await see('已封存 01:40 · 未录 28 秒');await shot('gap');
    await go('end');await see('模拟历时 03:02 · 原音 02:34 · 未录 28 秒');
    await reset();

    // Do not seed or replace the page's random choice. Check both hidden stages against the reveal.
    const blind=[];
    for(const inv of [false,true]){
      if(inv)await role('investor');
      await go('blind');
      const src=await $('#audio').getAttribute('src');
      const take=Object.keys(tracks).find(k=>tracks[k]===src);
      assert.ok((inv?['base','invite']:['base','move','near']).includes(take));
      blind.push(take);
      const hidden=async ()=>{
        await see('随机试听');
        await none('details, .notebook, #quote, #sources, blockquote, [data-act="clip"]');
        assert.doesNotMatch(await body(),/原版|请求移到|紧跟请求|复谈邀请|揭晓版本|工程师|二十分钟|第 10 句/);
      };
      await hidden();await listen(take,inv?139:0,inv?154:30);
      if(!inv)await shot('blind-first');
      const first='短段里我还没听明白。',second='整场里的下一步还需要确认。';
      await answer(first);await hidden();await listen(take,0,154);
      assert.ok(!(await body()).includes(first));
      assert.equal((await $('label:has(#answer)').innerText()).trim(),
        '对方希望你做什么？你怎么理解其中的理由和条件？');
      assert.doesNotMatch(await body(),/还要等什么|谁负责下一步|哪些结果已有依据|还有什么没得到验证/);
      await shot(inv?'blind-investor-whole':'blind-whole');
      await answer(second);await see('揭晓版本');await see('刚才听的是「'+titles[take]+'」');
      assert.equal(await $('.notebook').count(),1);
      await see(first,'.notebook');await see(second,'.notebook');
      // A single revealed version must fill the content width, not half a two-column grid.
      const panel=await $('.evidence > .stack').boundingBox();
      const deck=await $('.deck').boundingBox();
      assert.ok(panel && deck && Math.abs(panel.x-deck.x)<1 && Math.abs(panel.width-deck.width)<1,
        'random reveal must span the player width');
      await shot(inv?'blind-reveal':'blind-manager-reveal');
      await reset();
    }
    await shot('reset');
    await go('start');assert.equal(await $('#answer').inputValue(),'');
    await go('unclear');await go('note');await answer('刷新前的临时回答。');
    await role('investor');await none('.notebook');
    await page.reload();await check('reload');
    assert.equal(await $('#device').inputValue(),'phone');
    await go('start');assert.equal(await $('#answer').inputValue(),'');
    await none('.notebook');
    assert.deepEqual(await context.cookies(),[]);
    assert.deepEqual(await page.evaluate(async ()=>[await indexedDB.databases(),await caches.keys()]),[[],[]]);
    assert.deepEqual(seen.sort(),[...pick[label]].sort());
    console.log('PASS',label,'staffing request to manager 110-126 vs ending 139-154, unique text cues, blind neutral question + full width for both roles');
    console.log('PASS',label,width,height,'4 FLAC/154s/seek/cross60, edits & cue maps, roles/answers, sources, 3 devices + text, cuts='+cut+',100 gaps=8,20, blind='+blind.join('/')+', reset/reload, 0 network/mic/storage/overflow');
  } finally {
    await context.close();
  }
}

(async()=>{
  const before=fingerprint();
  let dir,images;
  if(batch){
    assert.match(batch,/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/);
    dir=resolve(__dirname,'shots',batch);
    assert.ok(!existsSync(dir),'Choose a new PREVIEW_BATCH; output already exists');
    images=new Map();
  }
  const browser=await chromium.launch(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{});
  try {
    console.log('Chromium',browser.version(),'- offline, muted -',batch?'shots/'+batch:'no screenshots');
    console.log('SHA-256 prefixes\n'+before);
    for(const size of sizes)await test(browser,...size,images);
    assert.equal(fingerprint(),before,'Preview changed during run; rerun on final assets');
  } finally {
    await browser.close();
  }
  console.log('PASS all contexts and browser closed; assets unchanged during run');
  if(images){
    // Publish only complete, passing runs. Refuse races with any other writer.
    mkdirSync(resolve(__dirname,'shots'),{recursive:true});
    mkdirSync(dir);
    for(const [name,png] of images)writeFileSync(resolve(dir,name),png,{flag:'wx'});
    console.log('Saved',images.size,'full-page screenshots');
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
