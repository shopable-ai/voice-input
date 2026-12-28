// Start the formal Expo Web entry with node scripts/web.cjs 19162 19163. See layout/acceptance.zh-CN.md.
const {chromium} = require('playwright');
const {createHash} = require('node:crypto');
const {mkdirSync, writeFileSync} = require('node:fs');
const {join} = require('node:path');
const origin = process.env.VOICE_WEB_ORIGIN || 'http://127.0.0.1:19162';
if (!['http://127.0.0.1:19160','http://127.0.0.1:19162'].includes(origin)) throw Error('Local Expo origin required');
const executablePath = '/Applications/ego lite.app/Contents/MacOS/ego lite';
const sha = value => createHash('sha256').update(value).digest('hex');
const tag = process.env.LAYOUT_RUN || new Date().toISOString().replaceAll(':','-');
if (!/^[a-zA-Z0-9_-]+[a-zA-Z0-9_.-]*$/.test(tag)) throw Error('Invalid LAYOUT_RUN');
const base = join(__dirname, '../evidence/settings-ui-2026-12-24/layout');
mkdirSync(base, {recursive:true});
const dir = join(base, tag);
mkdirSync(dir); // Never overwrite a prior run.
const normal = {width:390,height:844}, compact = {width:320,height:568};
const role = (root,type,name) => root.getByRole(type,{name,exact:true});
const button = (root,name) => role(root,'button',name);
const textbox = (root,name) => role(root,'textbox',name);
const computerStatus = (row,status) => row.getByTestId('configured-computer-icon').and(row.locator('[data-status="'+status+'"]'));
const computerDrawerTail = panel => panel.getByTestId('input-checks').getByRole('button').last();
async function checkComputerRow(row,id,maxHeight=50) {
  const name=row.getByTestId('computer-row-name'),address=row.getByTestId('computer-row-address');
  const [rowBox,nameBox,addressBox]=await Promise.all([row.boundingBox(),name.boundingBox(),address.boundingBox()]);
  const visible={name:await name.innerText(),address:await address.innerText(),text:await row.innerText(),rowBox,nameBox,addressBox};
  const overlap=Math.min(nameBox.y+nameBox.height,addressBox.y+addressBox.height)-Math.max(nameBox.y,addressBox.y);
  check(id,'电脑名称和地址同一行，无额外选择图标',visible.name===binding.deviceName && visible.address===binding.address &&
    visible.text.replace(/\s+/g,'')===binding.deviceName+binding.address && rowBox.height>=48 && rowBox.height<=maxHeight &&
    nameBox.x+nameBox.width<=addressBox.x && overlap>0 && !await row.getByTestId('computer-selected-marker').count(),visible,[id]);
}
const draft = '# 设置验收\n\n'+Array.from({length:32},(_,i)=>'原稿保持 · '+(i+1)).join('\n');
const service = 'wss://asr.layout.invalid/stream';
const binding = {state:'ACTIVE',online:true,receiveReady:true,applyReady:true,target:null,reason:null,
  senderId:'33333333-3333-4333-8333-333333333333',targetDeviceId:'44444444-4444-4444-8444-444444444444',
  pairingEpoch:'55555555-5555-4555-8555-555555555555',pin:'c'.repeat(64),
  deviceName:'布局测试电脑',address:'layout.local:8088',capabilities:{directFocusedInput:true,focusedInputCaptureV1:true}};
const candidates = Array.from({length:15}, (_,i)=>({host:'192.0.2.'+(i+1),port:8088,
  name:i===14?'末项测试电脑长名称用于验证折行与表单可达性':'测试电脑 '+(i+1)}));
const run = {origin, executablePath, playwright:require('playwright/package.json').version,node:process.version,
  started:new Date().toISOString(),bundles:[],requests:[],blocked:[],errors:[],screenshots:{},tests:[],attempts:[],microphones:0};
let fixture=null, page, browser, context, pendingBundle;
const save = () => writeFileSync(join(dir,'results.json'),JSON.stringify(run,null,2)+'\n');
const check = (id,expected,ok,actual,images=[]) => {
  run.tests.push({id,expected,ok:!!ok,actual,images});
  if (!ok) console.error('FAIL',id,expected,JSON.stringify(actual)?.slice(0,220));
};
async function shot(id) {
  if (run.screenshots[id]) throw Error('Duplicate screenshot '+id);
  const bytes=await page.screenshot({path:join(dir,id+'.png')});
  run.screenshots[id]={sha256:sha(bytes),width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)};
  return id;
}
async function intercept(route) {
  const req=route.request(), url=new URL(req.url()), path=url.pathname;
  if (url.origin===origin) {
    if (path==='/voice-input/receiver-discovery.json') {
      run.requests.push('discovery'); return route.fulfill({json:{version:1,candidates}});
    }
    if (path.startsWith('/voice-input/receiver/')) {
      const action=path.split('/').pop();
      run.requests.push(action);
      if (action==='binding') return route.fulfill({contentType:'application/json',body:JSON.stringify(fixture)});
      const body=req.postDataJSON();
      if (action==='inspect' && body.address===binding.address)
        return route.fulfill({json:{address:binding.address,pin:binding.pin,deviceName:binding.deviceName}});
      if (action==='pair' && body.address===binding.address && body.code==='012345' && body.pin===binding.pin) {
        fixture={...binding}; return route.fulfill({json:fixture});
      }
    }
    if (path==='/__voice_refinement/mac96' && req.method()==='GET') {
      run.requests.push('model-description'); return route.fulfill({status:404});
    }
    if (!path.startsWith('/__voice') && !path.startsWith('/voice-input/') && req.method()==='GET') return route.continue();
  }
  run.blocked.push([req.method(),url.origin===origin?path:'external']); return route.abort();
}
function instrumentation() {
  window.layoutEvents=[];
  const label=el=>el?.getAttribute('aria-label')||el?.dataset?.testid||el?.innerText?.slice(0,20)||el?.tagName;
  for (const name of ['focusin','keydown','keyup','pointerdown']) addEventListener(name,e=>{
    window.layoutEvents.push([performance.now(),name,e.key||'',label(e.target)]);
  },true);
  let snapshot='';
  new MutationObserver(()=>{
    const d=document.querySelector('[role="dialog"]');
    const current=d?(d.getAttribute('aria-label')||d.innerText.slice(0,10)):'absent';
    if (current!==snapshot) window.layoutEvents.push([performance.now(),'dialog','',current]);
    snapshot=current;
  }).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-label','role']});
  window.layoutMic=0;
  navigator.mediaDevices.getUserMedia=async()=>{window.layoutMic++;throw new Error('No microphone in layout test')};
}
async function newPage() {
  if (page) {
    run.microphones+=await page.evaluate(()=>window.layoutMic);
    await page.close();
  }
  page=await context.newPage(); page.setDefaultTimeout(4000);
  page.on('pageerror',err=>run.errors.push(err.message.slice(0,200)));
  page.on('response',response=>{
    if (response.url().includes('.bundle?') && response.request().resourceType()==='script')
      pendingBundle=response.body().then(bytes=>run.bundles.push({path:new URL(response.url()).pathname,sha256:sha(bytes)}));
  });
  for(let attempt=0;attempt<30;attempt++) {
    const response=await page.goto(origin,{timeout:60000});
    if (response.ok()) break;
    if (response.status()!==503||attempt===29) throw Error('Web unavailable '+response.status());
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  await page.locator('[aria-label="编辑文稿"]:not([aria-disabled="true"])').waitFor({timeout:30000});
  await pendingBundle;
}
const focus = node => node.evaluate(el=>el===document.activeElement);
const active = () => page.evaluate(()=>document.activeElement.getAttribute('aria-label')||document.activeElement.dataset.testid||document.activeElement.innerText?.slice(0,25)||document.activeElement.tagName);
async function expectFocus(node,id) {
  await page.waitForFunction(el=>el===document.activeElement,await node.elementHandle(),{timeout:1300}).catch(()=>{});
  const ok=await focus(node);
  check(id,'焦点回到指定控件',ok,await active(),ok?[]:[await shot(id+'-miss')]);
}
// Observe after dispatch only. No delay or focus correction between closing and the next action.
async function race(stage) {
  const more=button(page,'更多操作'),menu=role(page,'dialog','更多操作'),pane=page.getByTestId('voice-pane');
  for (const action of ['Enter','Tab']) {
    const expected=action==='Enter'?'语音操作区':'展开右侧设备',images=[],failures=[];
    for (let i=0;i<18;i++) {
      await page.evaluate(()=>window.layoutEvents=[]);
      await more.press('Enter'); await menu.waitFor(); await page.keyboard.press('Escape');
      if (stage==='menu') await menu.waitFor({state:'hidden'});
      else await page.locator('[role="dialog"]').waitFor({state:'detached'});
      if (action==='Enter') await pane.press('Enter'); else await page.keyboard.press('Tab');
      const observed=await page.evaluate(async()=>{
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        return {events:window.layoutEvents,active:document.activeElement.getAttribute('aria-label'),dialog:document.querySelector('[role="dialog"]')?.getAttribute('aria-label')||null};
      });
      const target=observed.events.findLast(e=>e[1]==='keydown')[3];
      const ok=target===(action==='Enter'?expected:'更多操作') && observed.active===expected && !observed.dialog;
      run.attempts.push({stage,action,i,ok,...observed});
      if (!ok) failures.push(i);
      if (i===0 || (!ok && failures.length===1 && i!==0)) images.push(await shot('race-'+stage+'-'+action+'-'+i));
      if (await menu.isVisible()) {await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});}
    }
    check('race-'+stage+'-'+action,'18 次立即操作均落在 '+expected+'，菜单不重开',!failures.length,failures,images);
  }
  save();
}
const dlg = name => role(page,'dialog',name);
const frames = () => page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const tabs=['语音服务','电脑连接','偏好设置','文字整理'];
async function open(entry,id) {
  const action=button(page,entry==='菜单设置'?'更多操作':entry);
  const recovery=entry==='配对电脑'||entry==='检查电脑';
  const from=recovery?page.getByTestId('app-toolbar').getByTestId('cloud-computer').and(action):action;
  if (recovery) {
    await from.waitFor();
    const headers=await page.getByTestId('cloud-computer').count();
    const inline=await page.getByTestId('voice-computer-action').count();
    check(id+'-entry','恢复操作复用唯一顶栏电脑键，语音区无电脑键',headers===1&&!inline,{headers,inline});
  }
  await from.tap();
  if (entry==='更多操作'||entry==='菜单设置') await button(dlg('更多操作'),entry==='更多操作'?'电脑连接':'设置').tap();
  const panel=dlg(['更多操作','配对电脑','检查电脑'].includes(entry)?'电脑连接':'设置');
  await expectFocus(button(panel,'关闭'),id+'-in');
  return panel;
}
async function close(panel,id,entry,via='Escape') {
  if (via==='Escape') await page.keyboard.press(via);
  else if (via==='关闭') await button(panel,'关闭').tap();
  else await page.touchscreen.tap(via.x,via.y);
  await panel.waitFor({state:'hidden'});
  const target=entry==='语音操作区'?page.getByTestId('voice-pane')
    :entry==='配对电脑'||entry==='检查电脑'?page.getByTestId('cloud-computer'):button(page,entry);
  await expectFocus(target,id+'-out');
}
async function bounds(panel,last) {
  await frames();
  return panel.evaluate((dialog,item)=>{
    const find=id=>[...dialog.querySelectorAll('[data-testid="'+id+'"]')].at(-1);
    const drawer=find('settings-drawer'), panel=drawer||find('floating-sheet');
    const surface=find('settings-drawer-surface')||panel, scroll=find('sheet-content');
    const app=document.querySelector('[data-testid="app-toolbar"]').parentElement;
    const draft=document.querySelector('[data-testid="draft-content"]');
    function box(el) {
      const {left,top,right,bottom,width,height}=el.getBoundingClientRect();
      return {left,top,right,bottom,width,height};
    }
    const frame=box(app),outer=box(panel), white=box(surface), last=box(item), pane=box(scroll);
    const v=window.visualViewport, top=Math.max(frame.top,v.offsetTop), bottom=Math.min(frame.bottom,v.offsetTop+v.height);
    const hit=(x,y)=>{const el=document.elementFromPoint(x,y);return {x,y,panel:panel.contains(el),mask:find('sheet-backdrop').contains(el)}};
    const left=hit(frame.left+9,bottom-4),mask=hit(frame.right-5,drawer?bottom-4:outer.top-6);
    const keys=[...panel.querySelectorAll('[role="button"]')].map(node=>({name:node.getAttribute('aria-label')||node.innerText,...box(node)}));
    const nav=find('settings-navigation');
    const selected=nav?[...nav.querySelectorAll('[aria-pressed="true"]')].map(n=>n.getAttribute('aria-label')):[];
    return {frame,outer,white,last,lastLabel:item.textContent,lastPadding:getComputedStyle(item).paddingBottom,
      tail:white.bottom-last.bottom, bg:getComputedStyle(panel).backgroundColor,whiteBg:getComputedStyle(surface).backgroundColor,
      top,bottom,left,mask,pane,scroll:scroll.scrollTop,max:scroll.scrollHeight-scroll.clientHeight,
      header:box(find('overlay-panel-header')),close:box(find('overlay-panel-header').querySelector('[role="button"]')),
      overflow:Math.max(scroll.scrollWidth-scroll.clientWidth,panel.scrollWidth-panel.clientWidth,document.documentElement.scrollWidth-innerWidth),
      draftScroll:draft.scrollTop,draftMax:draft.scrollHeight-draft.clientHeight,selected,keys,drawer:!!drawer,
      focus:document.activeElement.getAttribute('aria-label'),visibleHeight:v.height,scale:v.scale};
  },await last.elementHandle());
}
const near=(a,b)=>Math.abs(a-b)<=1;
const fixed=(a,b)=>['header','close','outer'].every(k=>JSON.stringify(a[k])===JSON.stringify(b[k])) && a.draftScroll===b.draftScroll;
const atEnd=m=>near(m.scroll,m.max)&&m.last.top>=m.pane.top-1&&m.last.bottom<=m.pane.bottom+1&&near(m.tail,m.drawer?13:12);
function geometry(id,m,tab,images) {
  const {top,bottom,frame,outer,drawer,keys}=m;
  const ok=near(outer.bottom,bottom)&&m.overflow<=1 && m.mask.mask && !m.mask.panel && m.left.panel && !m.left.mask &&
    (drawer?(near(outer.top,top)&&near(outer.width,Math.min(400,frame.width*.8))&&near(outer.left,frame.left)&&
      m.bg==='rgb(237, 243, 240)'&&m.whiteBg==='rgb(255, 255, 255)'&&m.selected.length===1&&m.selected[0]===tab):outer.top>top) &&
    keys.filter(k=>['关闭','关闭发现结果','手动添加','查找电脑','应用地址','取消','配对',...tabs].includes(k.name)).every(k=>k.width>=44&&k.height>=44);
  check(id,drawer?'外框贴边、左下命中侧栏、右侧遮罩、页签唯一、触区≥44':'浮层贴底、上方遮罩、无横向溢出、触区≥44',ok,m,images);
}
async function scrollEnd(panel) {
  const pane=panel.getByTestId('sheet-content').last();
  const r=await pane.boundingBox();
  await page.mouse.move(r.x+r.width/2,r.y+r.height/2);
  await page.mouse.wheel(0,4000);
  await page.waitForFunction(el=>el.scrollHeight-el.clientHeight-el.scrollTop<1,await pane.elementHandle(),{timeout:1600}).catch(()=>{});
}
async function measure(panel,last,id,tab,requireLong=false) {
  const first=await bounds(panel,last), images=[await shot(id)];
  geometry(id+'-frame',first,tab,images);
  let end=first;
  if (first.max>1) {
    await scrollEnd(panel); end=await bounds(panel,last); images.push(await shot(id+'-end'));
  }
  const ok=first.scroll===0 && (!requireLong||first.max>1) && fixed(first,end) && atEnd(end) && end.draftMax>0;
  check(id+'-tail','起始在页首，内部滚到末项，标题及原稿固定，末项完整且尾距合规',ok,end,images);
  return end;
}
async function checkTaps(panel,m,id) {
  await page.touchscreen.tap(m.left.x,m.left.y);
  await frames();
  check(id+'-left','点左下后侧栏仍开',await panel.isVisible(),m.left,[id]);
  await close(panel,id,'打开设置',m.mask);
}
async function tabCycle(panel,id) {
  const count=await panel.evaluate(el=>[...el.querySelectorAll('button,input,textarea,select,a[href],[tabindex]')].filter(n=>n.tabIndex>=0 && !n.matches(':disabled,[aria-disabled="true"]')&&!n.closest('[hidden],[aria-hidden="true"],[inert]')&&n.getClientRects().length).length);
  const list=[];
  for (const key of ['Tab','Shift+Tab']) for(let i=0;i<count;i++) {
    await page.keyboard.press(key);
    list.push({key,name:await active(),inside:await panel.evaluate(el=>el.contains(document.activeElement))});
  }
  check(id,'正反 Tab 仅经过当前层，循环回关闭',count>1&&list.every(a=>a.inside)&&list[count-1]?.name==='关闭'&&list.at(-1)?.name==='关闭',list);
}

async function setup() {
  await page.getByTestId('voice-pane').press('Enter');
  const recovery=await open('配对电脑','pair-recovery');
  await shot('pair-recovery');await close(recovery,'pair-recovery','配对电脑','关闭');
  await button(page,'编辑文稿').tap();
  await textbox(page,'Markdown 源文').fill(draft); await button(page,'保存文稿').tap();
  await page.getByTestId('draft-content').evaluate(el=>el.scrollTop=100);
  run.draft=draft;
  const entry=button(page,'打开设置');
  await entry.press('Enter'); const panel=dlg('设置');
  await expectFocus(button(panel,'关闭'),'gear-key');
  const nav=panel.getByTestId('settings-navigation');
  const names=await nav.getByRole('button').allTextContents();
  check('tabs','四个页签顺序正确',JSON.stringify(names)===JSON.stringify(tabs),names,[await shot('gear')]);
  await tabCycle(panel,'drawer-tabs');
  for (const title of ['偏好设置','文字整理','电脑连接','语音服务']) {
    await button(nav,title).tap(); await frames();
    const selected=await nav.locator('[aria-pressed="true"]').allTextContents();
    const tree=await panel.ariaSnapshot();
    const marker=['语音识别服务','局域网发现','界面语言','快速方案'];
    const ok=selected.length===1 && selected[0]===title && marker.every((s,i)=>tree.includes(s)===(title===tabs[i]));
    check('tab-'+title,'唯一选中，只有当前页内容',ok,{selected,tree},[await shot('tab-'+tabs.indexOf(title))]);
  }
  await close(panel,'gear-key','打开设置');
  await button(page,'更多操作').press('Enter');const menu=dlg('更多操作');
  await expectFocus(button(menu,'电脑连接'),'menu-in');
  const rows=await menu.getByRole('button').allTextContents();
  check('menu','菜单顺序正确，发送禁用',rows.join(',')==='发送到电脑,电脑连接,设置'&&await button(menu,'发送到电脑').isDisabled(),rows,[await shot('more')]);
  await page.keyboard.press('Tab'); await expectFocus(button(menu,'设置'),'menu-tab');
  await page.keyboard.press('Enter'); await expectFocus(button(panel,'关闭'),'menu-settings-in');
  await close(panel,'menu-settings','更多操作','关闭');
  const toggle=page.getByTestId('app-toolbar').locator('[aria-controls="device-rail"]');
  await toggle.tap(); await button(page.getByTestId('device-rail'),'本地文稿').tap(); await toggle.tap();
  await button(page,'打开语音设置').waitFor(); await shot('voice-error');
  await open('打开语音设置','voice-error');await button(nav,'偏好设置').tap();
  await close(panel,'voice-error','打开语音设置','关闭');
  await open('打开语音设置','repair');
  await button(panel,'更改地址').tap(); await textbox(panel,'识别服务地址').fill(service);
  await button(panel,'应用地址').tap(); await role(panel,'switch','授权此识别服务').tap();
  await close(panel,'repair','打开设置');
  await shot('repaired'); save();
}
async function shortStates(label,size,paired=false) {
  await page.setViewportSize(size); await frames();
  if (!paired) {
    const id=label+'-asr',panel=await open('打开设置',id);
    const help=button(panel,'公司服务使用说明');
    check(id+'-authorization','已授权地址、麦克风',await role(panel,'switch','授权此识别服务').isChecked() && await button(panel,'检查麦克风').isVisible() && await page.getByTestId('active-asr-address').textContent()===service,await panel.ariaSnapshot(),[id]);
    await checkTaps(panel,await measure(panel,help,id,tabs[0]),id);
  }
  const id=label+'-pc',panel=await open('打开设置',id);
  await button(panel,'电脑连接').tap();
  const row=panel.getByTestId(paired?'configured-computer':'configured-computer-empty');
  await row.waitFor();
  if (paired) {
    await computerStatus(row,fixture.online?'online':'offline').waitFor();
    await checkComputerRow(row,id);
  }
  await checkTaps(panel,await measure(panel,computerDrawerTail(panel),id,tabs[1]),id);
  const sheet=await open('更多操作',label+'-sheet');
  const item=sheet.getByTestId(paired?'configured-computer':'configured-computer-empty');
  if (paired) {
    const status=fixture.online?'在线':'离线';await computerStatus(item,fixture.online?'online':'offline').waitFor();
    const destination=item.getByTestId('destination-computer');
    const labelText=await destination.getAttribute('aria-label');
    await checkComputerRow(item,label+'-sheet');
    check(label+'-health','读屏包含完整电脑名称、地址及状态，无投递操作',
      labelText.includes([binding.deviceName,binding.address,status].join(' · ')) &&
      !await sheet.getByTestId('open-receiver-delivery').count(),labelText,[label+'-sheet']);
  }
  const m=await measure(sheet,item,label+'-sheet');
  if(label==='normal') await tabCycle(sheet,'sheet-tabs');
  await close(sheet,label+'-sheet','更多操作',m.mask); save();
}
async function longDrawer() {
  await page.setViewportSize(compact);
  const panel=await open('打开设置','long'),help=button(panel,'公司服务使用说明');
  await help.tap();const last=panel.getByText(/首次使用请授权麦克风/).locator('..');
  const pane=panel.getByTestId('sheet-content');
  await pane.evaluate(el=>el.scrollTop=0);
  await measure(panel,last,'long',tabs[0],true);
  await button(panel,'电脑连接').tap();
  await measure(panel,computerDrawerTail(panel),'reset-short',tabs[1]);
  await button(panel,'语音服务').tap(); await frames();
  const pos=await pane.evaluate(el=>el.scrollTop);
  check('long-reset','切回语音服务回到顶部',pos===0,pos,[await shot('reset-long')]);
  await close(panel,'long','打开设置','关闭');save();
}

// Simulate an occluded visual viewport without resizing the layout viewport or painting a keyboard.
async function keyboard(show) {
  await page.evaluate(show=>{
    const v=window.visualViewport;
    if (show) Object.defineProperties(v,{height:{configurable:true,value:254},offsetTop:{configurable:true,value:18}});
    else {delete v.height;delete v.offsetTop;}
    v.dispatchEvent(new Event('resize'));
  },show);
  await frames();
}
async function visibleControl(node,id,focused=true) {
  await frames();
  const info=await node.evaluate(el=>{
    const rect=node=>node.getBoundingClientRect().toJSON();
    const pane=el.closest('[data-testid="sheet-content"]');
    const frame=pane.closest('[data-testid="settings-drawer"],[data-testid="floating-sheet"]');
    const input=rect(el),viewport=window.visualViewport;
    return {input,pane:rect(pane),scroll:pane.scrollTop,max:pane.scrollHeight-pane.clientHeight,overflow:pane.scrollWidth-pane.clientWidth,
      frame:rect(frame),header:rect(frame.querySelector('[data-testid="overlay-panel-header"]')),
      focus:el===document.activeElement,top:viewport.offsetTop,bottom:viewport.height+viewport.offsetTop,layout:innerHeight,
      hit:el.contains(document.elementFromPoint(input.x+input.width/2,input.y+input.height/2)),draft:document.querySelector('[data-testid="draft-content"]').scrollTop};
  });
  const {input,pane,frame,top,bottom,hit}=info;
  const ok=hit&&(!focused||info.focus)&&top===18&&bottom===272&&near(frame.bottom,bottom)&&frame.top>=top-1&&info.overflow<=1&&
    input.top>=pane.top-1&&input.bottom<=pane.bottom+1&&input.left>=pane.left-1&&input.right<=pane.right+1&&input.height>=44&&input.width>=44;
  check(id,'键盘视口 y18–272 内完整可见且中心可命中'+(focused?'，持有焦点':''),ok,info,[await shot(id)]);
  return info;
}
async function form(type,size,label) {
  await page.setViewportSize(size); await frames();
  const sheet=type==='sheet',pc=type==='pc'||sheet;
  const entry=sheet?'更多操作':'打开设置',panel=await open(entry,label);
  if (type==='pc') await button(panel,'电脑连接').tap();
  if (type==='model') {
    await button(panel,'去配置文字整理模型').tap();
    await role(panel,'combobox','模型服务').selectOption('custom');
    const field=textbox(panel,'模型接口地址');await field.tap();await keyboard(true);
    await field.fill('https://layout.invalid:0/v1/chat/completions');
    await visibleControl(field,label+'-input');await button(panel,'保存整理设置').tap();
    await panel.getByText('请输入有效的 HTTPS 模型接口地址。',{exact:true}).waitFor();
    await visibleControl(field,label+'-error');
  } else {
    const trigger=button(panel,pc?'手动添加':'更改地址');await trigger.tap();
    const field=textbox(panel,pc?'地址':'识别服务地址');
    await expectFocus(field,label+'-initial'); await keyboard(true);
    await field.fill(pc?'long-layout-test-device-address.example.invalid:8088':'wss://temporary-layout-service.example.invalid/long-segment/stream');
    const a=await visibleControl(field,label+'-input');
    if (pc) {
      await page.keyboard.press('Tab');
      const code=textbox(panel,'配对码'); await expectFocus(code,label+'-code-focus');
      await page.keyboard.type('012345');
      check(label+'-clear','明文六位码，前导零保留',await code.inputValue()==='012345' && await code.getAttribute('type')==='text',await code.inputValue());
      await visibleControl(code,label+'-code');
    } else {
      const presets=panel.locator('[data-testid^="asr-gateway-"]');
      const labels=await presets.allTextContents();
      check(label+'-presets','预设数量与本轮配置一致',labels.length===Number(process.env.VOICE_EXPECTED_PRESETS??6),labels);
      if(labels.length){await presets.first().scrollIntoViewIfNeeded();await shot(label+'-presets');}
    }
    const submit=button(panel,pc?'配对':'应用地址'),cancel=button(panel,'取消');
    await submit.scrollIntoViewIfNeeded();const b=await visibleControl(submit,label+'-submit',false);
    check(label+'-fixed','滚动后标题及原稿位置固定，提交可操作',JSON.stringify(a.header)===JSON.stringify(b.header)&&a.draft===b.draft&&await submit.isEnabled(),[a.scroll,b.scroll]);
    await cancel.scrollIntoViewIfNeeded();await visibleControl(cancel,label+'-cancel',false);
    await cancel.tap();await expectFocus(trigger,label+'-cancel-focus');
    if (!pc) check(label+'-retained','取消后原地址和授权不变',await page.getByTestId('active-asr-address').textContent()===service&&await role(panel,'switch','授权此识别服务').isChecked(),service);
  }
  await keyboard(false);await close(panel,label,entry);save();
}
async function discovery() {
  await page.setViewportSize(compact);
  const panel=await open('更多操作','find');
  const find=button(panel,'查找电脑');await find.tap();
  const results=page.getByTestId('floating-sheet').last();
  const last=button(results,'手动填写');await last.waitFor();
  const candidate=button(results,'选择, '+candidates.at(-1).name+', 192.0.2.15:8088');await candidate.waitFor();
  await expectFocus(button(results,'关闭发现结果'),'list-in');
  const dialog=dlg('发现的电脑');
  const m=await measure(dialog,last,'list',undefined,true);
  check('list-count','15 条受控结果，末行可达',await results.getByRole('button',{name:/^选择,/}).count()===15,m.max,['list-end']);
  await candidate.tap();await expectFocus(textbox(panel,'配对码'),'list-code');
  const address=await textbox(panel,'地址').inputValue();
  check('prefill','选择末行带入地址，原位编辑',address==='192.0.2.15:8088',address,[await shot('prefill')]);
  await button(panel,'取消').tap();await expectFocus(find,'list-cancel');
  await close(panel,'find','更多操作','关闭');save();
}

async function pair() {
  await page.setViewportSize(normal);
  const panel=await open('更多操作','online');
  await button(panel,'手动添加').tap();
  await textbox(panel,'地址').fill(binding.address);await textbox(panel,'配对码').fill('012345');
  check('no-early-pair','填写及取消无身份检查及配对',!run.requests.some(x=>['inspect','pair'].includes(x)),run.requests.slice(),[await shot('pair')]);
  await button(panel,'配对').tap();await panel.getByTestId('configured-computer').waitFor();
  const management=run.requests.filter(x=>['inspect','pair'].includes(x));
  check('pair','受控身份检查和配对各一次，已配置同名电脑',management.join(',')==='inspect,pair' && await panel.getByText(binding.deviceName,{exact:true}).isVisible(),management,[await shot('paired')]);
  const refresh=button(panel,'刷新状态');await refresh.press('Enter');
  await panel.getByText('已刷新连接状态',{exact:true}).waitFor(); await expectFocus(refresh,'refresh');await shot('refresh');
  const edit=button(panel,'编辑电脑');await edit.tap();await button(panel,'删除电脑').tap();
  await button(panel,'确认删除').waitFor();await shot('remove-cancel');
  await button(panel,'取消').tap();await expectFocus(button(panel,'删除电脑'),'return-edit');
  await button(panel,'取消').tap();await expectFocus(edit,'return-pencil');
  await close(panel,'online','更多操作');
  await shortStates('online-normal',normal,true);await shortStates('online-narrow',compact,true);
  fixture={...binding,online:false,receiveReady:false,applyReady:false,reason:'offline'};
  await shortStates('offline-normal',normal,true);await shortStates('offline-narrow',compact,true);
  await page.setViewportSize(normal);await newPage();
  const draftField=page.getByTestId('draft-content');await button(page,'编辑文稿').tap();
  const text=await draftField.inputValue();
  check('cold-draft','重开读回合成原稿全文',text===draft,text,[await shot('reopen')]);
  await button(page,'保存文稿').tap();
  const drawer=await open('打开设置','cold');
  const authorization=await role(drawer,'switch','授权此识别服务').isChecked();
  const endpoint=await page.getByTestId('active-asr-address').textContent();
  check('cold-asr','重开保留已授权地址',authorization&&endpoint===service,{authorization,endpoint},[await shot('cold-asr')]);
  await button(drawer,'电脑连接').tap();const row=drawer.getByTestId('configured-computer');
  await computerStatus(row,'offline').waitFor();
  const destination=await row.getByTestId('destination-computer').getAttribute('aria-label');
  check('cold-device','保留原设备和地址，未触发撤销', destination.includes(binding.address)&& !run.requests.includes('revoke'),destination,[await shot('cold-device')]);
  await close(drawer,'cold','打开设置');save();
}
async function bigText() {
  await page.setViewportSize(compact);
  for (const entry of ['打开设置','更多操作']) {
    const drawer=entry==='打开设置',id=drawer?'large-drawer':'large-sheet';
    const dialog=await open(entry,id);
    if (drawer) await button(dialog,'电脑连接').tap();
    const card=dialog.getByTestId('configured-computer');await card.waitFor();
    await dialog.evaluate(root=>{
      const text=[...root.querySelectorAll('*')].filter(n=>[...n.childNodes].some(c=>c.nodeType===Node.TEXT_NODE&&c.textContent.trim()));
      const sizes=text.map(n=>{const style=getComputedStyle(n);return [parseFloat(style.fontSize),parseFloat(style.lineHeight)]});
      text.forEach((n,i)=>{n.style.fontSize=2*sizes[i][0]+'px';if(Number.isFinite(sizes[i][1]))n.style.lineHeight=2*sizes[i][1]+'px'});
    });
    const result=await measure(dialog,drawer?computerDrawerTail(dialog):card,id,tabs[1]);
    await checkComputerRow(card,id,56);
    const edit=result.keys.find(k=>k.name==='编辑电脑');
    check(id+'-edit','放大后末项编辑控件仍可达',edit.top>=result.pane.top && edit.bottom<=result.pane.bottom+1 && edit.width>=44&&edit.height>=44,edit,[id]);
    await close(dialog,id,entry);
  }
}
async function main() {
  browser=await chromium.launch({executablePath,args:['--disable-background-networking','--disable-component-update','--disable-sync']});
  try {
    run.browser=browser.version();
    context=await browser.newContext({hasTouch:true,locale:'zh-CN',viewport:normal,serviceWorkers:'block',permissions:['microphone']});
    await context.route('**/*',intercept);
    await context.routeWebSocket('**/*',ws=>{
      if (!ws.url().startsWith('ws://127.0.0.1:1916')) run.blocked.push(['ws','external']);
      return ws.close();
    });
    await context.addInitScript(instrumentation);
    await newPage();
    await page.getByText('电脑未配对',{exact:true}).waitFor();
    run.home=await page.locator('body').ariaSnapshot();
    await race('menu');await race('detached');
    await setup();
    await shortStates('normal',normal);await shortStates('narrow',compact);
    await shortStates('landscape',{width:844,height:390});
    await shortStates('desktop',{width:1280,height:800});
    await longDrawer();
    for (const type of ['voice','pc','sheet','model']) await form(type,compact,type);
    await discovery();await pair();await bigText();
    run.microphones+=await page.evaluate(()=>window.layoutMic);
    check('audit','无采集、外发、投递或页面报错，所有页面实收同一构建',!run.microphones && !run.errors.length && !run.blocked.length && !run.requests.includes('exchange') && new Set(run.bundles.map(b=>b.sha256)).size===1,
      {mic:run.microphones,requests:run.requests,blocked:run.blocked,errors:run.errors,bundles:run.bundles});
  } catch(e) {
    if (page&&!page.isClosed()) {
      await shot('interrupted').catch(()=>{});
      run.lastTree=await page.locator('body').ariaSnapshot().catch(()=>null);
    }
    run.errors.push(String(e)); throw e;
  } finally {
    await browser.close();
    run.finished=new Date().toISOString(); save();
    console.log(tag,run.tests.length,'checks',run.tests.filter(t=>!t.ok).map(t=>t.id),run.bundles);
    if (run.tests.some(t=>!t.ok)||run.errors.length) process.exitCode=1;
  }
}
main().catch(e=>{console.error(e);process.exitCode=1});
