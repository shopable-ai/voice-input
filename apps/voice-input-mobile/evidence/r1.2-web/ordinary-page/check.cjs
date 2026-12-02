const assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const {join} = require('node:path');
const origin = process.env.VOICE_WEB_URL || 'http://127.0.0.1:8096';
const dir = process.env.VOICE_EVIDENCE_DIR || __dirname;
const sizes = [[320,568],[360,640],[390,844],[844,390]];
const formats = [['普通文字',0,0],['H1',-90,0],['H2',-60,0],['H3',60,0],['H4',90,0],['换行',0,60],['双换行',0,110],['列表',-46,-46],['待办',46,-46],['引用',-46,46],['加粗',46,46],['取消',0,-60]];

(async () => {
  const browser = await chromium.launch({executablePath:process.env.VOICE_CHROME});
  try {
    const context = await browser.newContext({locale:'zh-CN',permissions:['clipboard-read','clipboard-write']});
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    page.setDefaultTimeout(8000);
    const errors=[];
    const asr=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text())});
    page.on('websocket',ws=>{if(new URL(ws.url()).host!==new URL(origin).host)asr.push(ws.url())});
    const button = name => page.getByRole('button',{name,exact:true});
    const id = name => page.getByTestId(name);
    const box = name => id(name).boundingBox();
    const center = b => [b.x+b.width/2,b.y+b.height/2];
    const sameCenter = async before => {
      const after = center(await box('gesture-handle'));
      return Math.hypot(after[0]-before[0],after[1]-before[1])<1;
    };
    const drag = async (x,y,dy) => {
      await page.mouse.move(x,y); await page.mouse.down();
      await page.mouse.move(x,y+dy,{steps:3}); await page.mouse.up();
    };
    const candidate = async label => id('gesture-candidate').getByText(new RegExp('^'+label+' · .* · 松手归中$')).waitFor();
    const waitReady = () => button('编辑文稿').click({trial:true});
    const waitBoardLayout = () => page.waitForFunction(() => {
      const pane = document.querySelector('[data-testid=voice-pane]').getBoundingClientRect();
      const board = document.querySelector('[data-testid=gesture-board]')?.getBoundingClientRect();
      const transcript = document.querySelector('[data-testid=voice-transcript]').getBoundingClientRect();
      const size = Math.max(64,Math.min(420,pane.width-20,pane.height-80-(transcript.y-pane.y-4)));
      const width = Math.min(Math.max(size,200),Math.max(0,pane.width-16));
      return board && Math.abs(board.width-width)<1 && Math.abs(board.height-size)<1;
    });
    await page.goto(origin);
    await waitReady();
    assert.deepEqual(await page.evaluate(()=>[crossOriginIsolated,typeof window.__voiceInputUiTest,(navigator.permissions!==undefined)]),[true,'undefined',true]);
    const prototype = await context.newPage();
    await prototype.goto(process.env.VOICE_PROTOTYPE_URL || 'http://127.0.0.1:18194/voice-input.html');
    await page.bringToFront();
    for (const [width,height] of sizes) {
      await page.setViewportSize({width,height});
      await prototype.setViewportSize({width,height});
      await page.reload(); await waitReady();
      await id('draft-splitter').press('Home');
      await id('voice-transcript').getByText('识别服务未配置或授权').waitFor();
      await waitBoardLayout();
      await page.screenshot({path:join(dir,'app-'+width+'x'+height+'.png')});
      await prototype.screenshot({path:join(dir,'prototype-'+width+'x'+height+'.png')});
      const line=await box('draft-splitter-line'), hit=await box('draft-splitter');
      assert.deepEqual([line.height,hit.width,hit.height],[12,88,44]);
      assert.equal(line.y+6,hit.y+22);
      const centerX=center(hit)[0];
      assert.deepEqual(await page.evaluate(([x,y])=>[-20,-8,0,8,20].map(offset=>document.elementFromPoint(x,y+offset).dataset.testid),[centerX,hit.y+22]),Array(5).fill('draft-splitter'));
      await drag(centerX,hit.y+5,-36);
      const upper=await box('draft-splitter');
      assert.ok(upper.y<hit.y);
      await drag(centerX,upper.y+40,47);
      const lower=await box('draft-splitter');
      assert.ok(lower.y>upper.y);
      const x=centerX, y=lower.y+39;
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-24}]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      assert.ok(Math.abs((await box('draft-splitter')).y-(lower.y-24))<=1);
      assert.equal(await id('gesture-candidate').count(),0);
      const ratio = await id('draft-splitter').getAttribute('aria-valuenow');
      await page.reload(); await waitReady();
      assert.equal(await id('draft-splitter').getAttribute('aria-valuenow'),ratio);
      await button('全屏语音').click();
      await id('draft-splitter').waitFor({state:'hidden'});
      await button('显示文稿').click();
      assert.equal(await id('draft-splitter').getAttribute('aria-valuenow'),ratio);
      await id('draft-splitter').press('Home');
      await button('编辑文稿').click();
      await page.getByRole('textbox',{name:'Markdown 源文'}).waitFor();
      const beforeLocked=await box('draft-splitter-line');
      assert.equal(await id('draft-splitter').getAttribute('aria-disabled'),'true');
      await drag(centerX,beforeLocked.y+6,-31);
      assert.equal((await box('draft-splitter-line')).y,beforeLocked.y);
      await button('保存文稿').click();
      assert.notEqual(await id('draft-splitter').getAttribute('aria-disabled'),'true');
      for (const full of [false,true]) {
        if(full) await button('全屏语音').click();
        await waitBoardLayout();
        const pane=await box('voice-pane');
        const [cx,cy]=center(await box('gesture-handle'));
        const anchor = id('anchor-h4');
        const anchored=await anchor.boundingBox();
        const outer=(await box('gesture-outer-ring')).width/2;
        for(const [label,dx,dy] of formats){
          await page.mouse.move(cx,cy); await page.mouse.down();
          await id('voice-transcript').getByText('手势练习 · 未录音').waitFor();
          await page.mouse.move(cx+dx,cy+dy,{steps:2});
          await candidate(label);
          const [knobX,knobY]=center(await box('gesture-handle'));
          assert.ok(Math.hypot(knobX-cx,knobY-cy)<=outer+1);
          assert.deepEqual(await anchor.boundingBox(),anchored);
          await page.mouse.up();
          await id('gesture-candidate').waitFor({state:'hidden'});
        }
        const caption = await box('voice-transcript');
        for(const [x,y] of [[4,pane.y+15],[width-4,pane.y+15],[25,pane.y+22],[width/2,caption.y+2]]){
          await page.mouse.move(x,y); await page.mouse.down(); await candidate('普通文字');
          await page.mouse.up();
        }
        await page.mouse.move(cx,cy); await page.mouse.down();
        for(const [dx,label] of [[77,'H4'],[70,'H4'],[65,'H3'],[25,'H3'],[20,'普通文字']]){
          await page.mouse.move(cx+dx,cy); await candidate(label);
        }
        await page.mouse.move(cx+120,cy); await candidate('H4');
        if(width===390&&!full)await page.screenshot({path:join(dir,'app-390x844-practice.png')});
        await page.keyboard.press('Escape'); await id('gesture-candidate').waitFor({state:'hidden'}); await page.mouse.up();
        await new Promise(resolve=>setTimeout(resolve,280));
        assert.ok(await sameCenter([cx,cy]));
        if(full) await button('显示文稿').click();
      }
      await button('打开语音设置').click();
      await button('关闭并保存').click();
      await id('draft-splitter').press('ArrowUp');
      assert.equal(await id('draft-pane').innerText(),'文稿为空');
      assert.deepEqual(asr,[]);
      console.log(width+'x'+height+' PASS 12/44 px + two-sided mouse drag, touch drag, ratio after reload/fullscreen, keyboard, edit lock, split/full 24 practice outcomes, edges, hysteresis, recenter, settings, no ASR connection');
    }
    await prototype.close();
    await button('打开语音设置').click();
    await page.getByRole('textbox',{name:'语音识别服务'}).fill('ws://127.0.0.1:18767');
    await page.getByRole('switch',{name:'授权此识别服务'}).click();
    const {targetInfo}=await cdp.send('Target.getTargetInfo');
    await cdp.send('Browser.setPermission',{origin,permission:{name:'microphone'},setting:'denied',browserContextId:targetInfo.browserContextId});
    await button('授权').click();
    await page.getByRole('alert').filter({hasText:'无法使用麦克风'}).waitFor();
    await button('关闭并保存').click();
    await id('voice-transcript').getByText('麦克风未授权').waitFor();
    const [voiceX,voiceY] = center(await box('gesture-handle'));
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:voiceX,y:voiceY}]});
    await candidate('普通文字');
    await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    await id('gesture-candidate').waitFor({state:'hidden'});
    assert.deepEqual(asr,[]);
    assert.equal(await button('采用原文并写入').count(),0);
    console.log('PASS Chromium permission denial, touch cancellation, no final or ASR socket');
    await button('编辑文稿').click();
    await page.getByRole('textbox',{name:'Markdown 源文'}).fill('# 测试文稿');
    await button('保存文稿').click();
    await button('复制全文').click();
    await page.waitForFunction(async()=>await navigator.clipboard.readText()==='# 测试文稿');
    await button('更多操作').click();await button('清空文稿').click();
    await button('取消').click();
    assert.match(await id('draft-pane').innerText(),/测试文稿/);
    const second=await context.newPage();
    await second.goto(origin);
    const draftUnavailable=second.getByRole('alert').filter({hasText:'暂时打不开本地文稿'});
    await draftUnavailable.waitFor();
    assert.equal(await second.getByTestId('draft-pane').getByText('文稿为空').count(),0);
    await page.close();
    await second.getByRole('button',{name:'重试',exact:true}).click();
    await second.getByRole('button',{name:'编辑文稿',exact:true}).click({trial:true,timeout:10000});
    assert.match(await second.getByTestId('draft-pane').innerText(),/测试文稿/);
    await second.getByRole('button',{name:'更多操作',exact:true}).click();
    await second.getByRole('button',{name:'清空文稿',exact:true}).click();
    await second.getByRole('button',{name:'清空',exact:true}).click();
    await second.getByTestId('draft-pane').getByText('文稿为空').waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS real OPFS conflict, close owner, in-page retry and original draft recovered; edit, clipboard, clear cancel and confirm');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
