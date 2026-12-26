// Prepend const config = {spaceId, prototypeUrl, webUrl, evidenceFile} and pipe this script to ego-browser nodejs.
(async () => {
  const {default: assert} = await import('node:assert/strict');
  const {createServer, request} = await import('node:http');
  const {once} = await import('node:events');
  const {writeFile} = await import('node:fs/promises');
  const task = await taskSpace(config.spaceId);
  const prototype = task.page('p1');
  const app = (await task.pages()).find(page => page.label !== 'p1') ?? await task.newPage();
  const output = {};
  const button = name => '[role="button"][aria-label=' + JSON.stringify(name) + ']';
  const frame = '[data-testid="floating-sheet"]';
  const results = '[data-testid="receiver-discovery-results"]';
  const settings = '[data-testid="computer-settings-content"]';
  const search = button('Find computers');
  const searchAgain = button('Search again');
  const closeResults = button('Close discovery results');
  const address = 'input[aria-label="Address"]';
  const code = 'input[aria-label="Pairing code"]';
  const original = {state:'ACTIVE', online:true, receiveReady:true, applyReady:true, target:null, reason:null,
    address:'original.local:8088', deviceName:'Original Mac', pin:'a'.repeat(64),
    senderId:'33333333-3333-4333-8333-333333333333', targetDeviceId:'44444444-4444-4444-8444-444444444444',
    pairingEpoch:'55555555-5555-4555-8555-555555555555'};
  const candidate = {name:'mac4g', host:'192.168.1.63', port:58214};
  const advertised = candidate.host + ':' + candidate.port;
  const edited = 'edited-receiver.local:8088';
  const sameTarget = {name:original.deviceName,host:'192.168.1.62',port:8088,deviceId:original.targetDeviceId};
  const candidates = [candidate, {...candidate}, sameTarget, ...Array.from({length:12}, (_, index) => ({
    name:'Extra Mac ' + (index + 1), host:'192.168.1.' + (index + 70), port:8088,
  }))];
  const pinAt = value => (value === advertised ? 'b' : 'c').repeat(64);
  const requests = {discover:0, binding:0, inspect:[], pair:[], exchange:0, unexpected:[]};
  let binding = original;
  let nextScan = {candidates:[]};
  let holdBinding;
  let stage = '启动';
  const upstream = new URL(config.webUrl);
  const proxy = createServer(async (incoming, outgoing) => {
    const reply = (value, status = 200) => {
      if (!outgoing.destroyed) outgoing.writeHead(status, {'content-type':'application/json'}).end(JSON.stringify(value));
    };
    const url = new URL(incoming.url, upstream);
    if (url.pathname === '/voice-input/receiver-discovery.json') {
      requests.discover++;
      const {status, candidates, wait, settled} = nextScan;
      await wait;
      settled?.resolve();
      return reply({version:1, candidates}, status);
    }
    if (url.pathname.startsWith('/voice-input/receiver/')) {
      const chunks = [];
      for await (const chunk of incoming) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks));
      const action = url.pathname.split('/').at(-1);
      if (action === 'binding') {
        requests.binding++;
        if (holdBinding) {
          holdBinding.started.resolve();
          await holdBinding.release.promise;
        }
        return reply(binding);
      }
      if (action === 'inspect') {
        requests.inspect.push(body.address);
        return reply({address:body.address, pin:pinAt(body.address), deviceName:'Verified Mac'});
      }
      if (action === 'pair') {
        requests.pair.push({address:body.address, verifiedPin:body.pin === pinAt(body.address)});
        if (body.code !== '041234') return reply({error:'incorrect-code'}, 403);
        if (body.pin !== pinAt(body.address)) return reply({error:'identity-mismatch'}, 409);
        binding = {...original, address:body.address, deviceName:'Verified Mac', pin:body.pin,
          targetDeviceId:'88888888-8888-4888-8888-888888888888', pairingEpoch:'77777777-7777-4777-8777-777777777777'};
        return reply(binding);
      }
      if (action === 'exchange') requests.exchange++;
      else requests.unexpected.push(action);
      return reply({error:'unexpected'}, 400);
    }
    const forwarded = request(url, {method:incoming.method, headers:incoming.headers}, response => {
      outgoing.writeHead(response.statusCode, response.headers);
      response.pipe(outgoing);
    });
    forwarded.on('error', error => reply({error:error.message}, 502));
    incoming.pipe(forwarded);
  });

  async function resize(page, width, height) {
    await page.cdp('Page.bringToFront');
    await page.cdp('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:false});
    await page.waitForFunction(([w,h]) => innerWidth === w && innerHeight === h, [width,height]);
  }
  const click = (page, selector, label) => page.click(selector, {label});
  const visible = (page, selector) => page.waitForSelector(selector, {state:'visible', timeout:5000});
  const hidden = (page, selector) => page.waitForSelector(selector, {state:'hidden', timeout:5000});
  async function focused(page, selector) {
    try {
      await page.waitForFunction(value => document.activeElement?.matches(value), selector, {timeout:3200});
    } catch {
      const active = await page.evaluate(() => document.activeElement.getAttribute('aria-label') || document.activeElement.id || document.activeElement.tagName);
      assert.fail(stage + ' 应聚焦 ' + selector + '，实际聚焦 ' + active);
    }
  }
  const field = (page, selector) => page.evaluate(value => document.querySelector(value)?.value, selector);
  const includes = (page, selector, value) => page.waitForFunction(([s,v]) => document.querySelector(s)?.textContent.includes(v), [selector,value], {timeout:4500});
  const candidateLabel = data => ['Select',data.name,data.host + ':' + data.port].join(', ');
  const candidateButton = data => button(candidateLabel(data));
  const first = candidateButton(candidate);

  async function accessibleButton(page, selector, expectedName) {
    const {root} = await page.cdp('DOM.getDocument',{depth:0});
    const {nodeId} = await page.cdp('DOM.querySelector',{nodeId:root.nodeId,selector});
    const {nodes:[node]} = await page.cdp('Accessibility.getPartialAXTree',{nodeId,fetchRelatives:false});
    assert.equal(node.ignored,false);
    assert.equal(node.role.value,'button');
    assert.equal(node.name.value,expectedName);
    return node.name.value;
  }

  async function tapText(page, selector, label) {
    const point = await page.evaluate(([scope,value]) => {
      const item = [...document.querySelector(scope).querySelectorAll('*')].find(node => node.textContent === value && !node.children.length);
      const {x,y,width,height} = item.getBoundingClientRect();
      const point = {x:Math.floor(x+width/2), y:Math.floor(y+height/2)};
      return {...point, hit: document.querySelector(scope).contains(document.elementFromPoint(point.x,point.y))};
    }, [selector,label]);
    assert.equal(point.hit, true, label);
    await page.cdp('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[{x:point.x,y:point.y}]});
    await page.cdp('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
  }

  async function checkPrototype(entry, width, height) {
    await resize(prototype,width,height);
    const gear = entry === 'settings';
    const opener = gear ? '#settingsButton' : '#more';
    await click(prototype,opener,'打开原型管理入口');
    await click(prototype,gear ? '#settingsComputer' : '#openDevices','进入电脑连接');
    const before = await prototype.evaluate(() => JSON.stringify(window.__voiceDemo.state));
    await click(prototype,'#scanLAN','查找模拟电脑');
    await focused(prototype,'#closeScan');
    await prototype.keyboard.press('Tab');
    await focused(prototype,'#rescan');
    await prototype.keyboard.press('Enter');
    await focused(prototype,'#rescan');
    await includes(prototype,'#scanCount','已重新查找');
    await prototype.keyboard.press('Escape');
    await focused(prototype,'#scanLAN');
    await click(prototype,'#scanLAN','重新打开原型抽屉');
    const row = '#scanResults .scan-result:first-child button';
    const name = await accessibleButton(prototype,row,'选择，Mac 主控机，192.168.1.101:8088');
    await click(prototype,row + (gear ? ' .scan-select' : ' strong'),'一次选择模拟电脑');
    await hidden(prototype,'#scanDrawer');
    await focused(prototype,'#deviceCode');
    const values = {name:await field(prototype,'#deviceName'),address:await field(prototype,'#deviceAddr')};
    assert.deepEqual(values,{name:'Mac 主控机',address:'192.168.1.101:8088'});
    assert.equal(await prototype.evaluate(() => document.querySelector('label[for="deviceName"]').textContent), '名称');
    assert.equal(await prototype.evaluate(() => document.querySelector('#deviceError').textContent), '');
    await prototype.fill('#deviceAddr',edited);
    assert.equal(await field(prototype,'#deviceAddr'),edited);
    await click(prototype,'#cancelDevice','取消模拟电脑编辑');
    await focused(prototype,'#scanLAN');
    await click(prototype,'#scanLAN','查找后测试逐层退出');
    await prototype.keyboard.press('Escape');
    await focused(prototype,'#scanLAN');
    await prototype.keyboard.press('Escape');
    await focused(prototype,opener);
    assert.equal(await prototype.evaluate(() => JSON.stringify(window.__voiceDemo.state)),before);
    return {...values, accessibleName:name, select:gear ? '行尾' : '行正文', focus:'配对码 → 查找电脑 → 入口'};
  }

  async function openApp(entry) {
    const gear = entry === 'settings';
    const opener = button(gear ? 'Open settings' : 'More actions');
    const computers = 'loc=role:button[name="Computers"]';
    await visible(app,opener);
    await app.press(opener,'Enter');
    await visible(app,computers);
    await app.press(computers,'Enter');
    await visible(app,search + ':not([aria-disabled="true"])');
    return opener;
  }

  async function checkGeometry() {
    const measured = await app.evaluate(([frame,results,row,retry,close]) => {
      const list = document.querySelector(results);
      const panel = list.closest(frame);
      const rect = node => node.getBoundingClientRect();
      const hitbox = selector => {
        const node = document.querySelector(selector);
        const box = rect(node);
        return {width:Math.round(box.width), height:Math.round(box.height), hit:node.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))};
      };
      const scroll = panel.querySelector('[data-testid="sheet-content"]');
      return {bottom:rect(panel).bottom, viewport:innerHeight, top:rect(panel).top,
        closeY:rect(document.querySelector(close)).y, scrollHeight:scroll.scrollHeight, scrollViewport:scroll.clientHeight,
        horizontalOverflow:scroll.scrollWidth-scroll.clientWidth, hits:[row,retry,close].map(hitbox),
        underlyingInert:!!document.querySelector('[data-testid="computer-settings-content"]').closest('[inert]')};
    }, [frame,results,first,searchAgain,closeResults]);
    assert.ok(measured.top > 0 && Math.abs(measured.bottom - measured.viewport) <= 1);
    assert.equal(measured.horizontalOverflow,0);
    assert.equal(measured.underlyingInert,true);
    for (const {width,height,hit} of measured.hits) assert.ok(width >= 44 && height >= 44 && hit, JSON.stringify(measured.hits));
    return measured;
  }

  proxy.listen(0,'127.0.0.1');
  await once(proxy,'listening');
  const setup = await app.cdp('Page.addScriptToEvaluateOnNewDocument',{source:[
    'Object.defineProperty(navigator,"language",{value:"en-US"});',
    'Object.defineProperty(navigator,"languages",{value:["en-US","en"]});',
    'window.egoMicrophoneRequests=0;',
    'const devices=navigator.mediaDevices;',
    'const requestMicrophone=devices.getUserMedia.bind(devices);',
    'devices.getUserMedia=(...args)=>{window.egoMicrophoneRequests++;return requestMicrophone(...args);};',
  ].join('\n')});
  try {
    const prototypeUrl = new URL(config.prototypeUrl);
    prototypeUrl.searchParams.set('ego-run', String(Date.now()));
    await prototype.goto(prototypeUrl.href);
    output.prototype = {};
    for (const [entry,width,height] of [['more',390,844],['settings',844,390]]) {
      output.prototype[entry] = await checkPrototype(entry,width,height);
      console.log('HTML',entry,'通过');
    }
    await resize(app,390,844);
    await app.goto('http://127.0.0.1:' + proxy.address().port + '/',{timeout:45000});
    const reopen = await openApp('more');
    await includes(app,settings,original.deviceName);
    stage = '搜索中重复按重试及取消';
    const pending = Promise.withResolvers();
    const settled = Promise.withResolvers();
    nextScan = {candidates:[candidate],wait:pending.promise,settled};
    await app.press(search,'Enter');
    await focused(app,closeResults);
    await includes(app,results,'Looking for computers');
    await app.keyboard.press('Tab');
    await focused(app,searchAgain);
    await app.keyboard.press('Enter');
    await app.keyboard.press('Enter');
    assert.equal(requests.discover,1);
    await app.keyboard.press('Escape');
    await focused(app,search);
    pending.resolve();
    await settled.promise;
    await hidden(app,results);

    stage = '搜索错误、空结果及手动添加';
    nextScan = {status:503};
    await app.press(search,'Enter');
    await includes(app,results,'Computer discovery is unavailable');
    await app.keyboard.press('Tab');
    await focused(app,searchAgain);
    nextScan = {candidates:[]};
    await app.keyboard.press('Enter');
    await includes(app,results,'No other computers found');
    await focused(app,searchAgain);
    await click(app,results + ' ' + button('Add manually'),'从空结果手动添加');
    await focused(app,address);
    const manualDefault = await field(app,address);
    assert.equal(manualDefault,'');
    await click(app,button('Cancel'),'取消手动添加');
    await focused(app,settings + ' ' + button('Add manually'));
    await app.press(button('Edit computer'),'Enter');
    await focused(app,address);
    const editDefault = await field(app,address);
    assert.equal(editDefault,original.address);
    await click(app,button('Cancel'),'取消已配对电脑编辑');
    await focused(app,button('Edit computer'));

    stage = '长列表、重试及触控行正文';
    nextScan = {candidates};
    await app.press(search,'Enter');
    await visible(app,first);
    await includes(app,results,'Computers found: 13');
    assert.equal(await app.evaluate(selector => document.querySelector(selector).querySelectorAll('[aria-label^="Select,"]').length,results),13);
    const accessibleName = await accessibleButton(app,first,candidateLabel(candidate));
    const geometry = await checkGeometry();
    assert.ok(geometry.scrollHeight > geometry.scrollViewport);
    const last = candidateButton(candidates.at(-1));
    await app.focus(last);
    await app.waitForFunction(([target,section,panel]) => {
      const row = document.querySelector(target).getBoundingClientRect();
      const viewport = document.querySelector(section).closest(panel).querySelector('[data-testid="sheet-content"]').getBoundingClientRect();
      return row.top >= viewport.top && row.bottom <= viewport.bottom + 1;
    }, [last,results,frame], {timeout:3500});
    await app.keyboard.press('Tab');
    await focused(app,results + ' ' + button('Add manually'));
    const scrolled = await app.evaluate(([section,panel,selector]) => ({
      top:document.querySelector(section).closest(panel).querySelector('[data-testid="sheet-content"]').scrollTop,
      closeY:document.querySelector(selector).getBoundingClientRect().y,
    }), [results,frame,closeResults]);
    assert.ok(scrolled.top > 0);
    assert.equal(scrolled.closeY,geometry.closeY);
    nextScan = {candidates:[candidate]};
    await app.press(searchAgain,'Enter');
    await visible(app,first);
    await includes(app,results,'Computers found: 1');
    await focused(app,searchAgain);
    await app.cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    await tapText(app,first,candidate.name);
    await hidden(app,results);
    await focused(app,address);
    await includes(app,settings,candidate.name);
    assert.equal(await field(app,address),advertised);
    await hidden(app,code);
    await app.fill(address,edited);
    assert.equal(await field(app,address),edited);
    await click(app,button('Cancel'),'取消发现电脑编辑');
    await focused(app,search);
    await includes(app,settings,original.deviceName);
    assert.deepEqual(requests.inspect,[]);
    assert.deepEqual(requests.pair,[]);
    // Discovery also refreshes the saved target. Hold that refresh while dismissing the drawer.
    stage = '配对状态刷新期间关闭发现';
    holdBinding = {started:Promise.withResolvers(),release:Promise.withResolvers()};
    await app.press(search,'Enter');
    await visible(app,first);
    await Promise.race([holdBinding.started.promise, import('node:timers/promises').then(({setTimeout}) =>
      setTimeout(3500, undefined, {ref:false}).then(() => assert.fail('扫描后未刷新配对状态')))]);
    try {
      await click(app,closeResults,'刷新配对状态时关闭发现');
      await hidden(app,results);
      await focused(app,search);
    } finally {
      holdBinding.release.resolve();
      holdBinding = undefined;
    }
    stage = '遮罩关闭及返回更多操作';
    await app.press(search,'Enter');
    await visible(app,first);
    await app.mouse.click(5,5,{label:'点遮罩关闭发现抽屉'});
    await focused(app,search);
    await app.keyboard.press('Escape');
    await focused(app,reopen);
    output.webMore = {manualDefault, editDefault, candidates:13, deduplicated:2, accessibleName, geometry, scrolled, focusDuringBindingRefresh:true,
      focus:'关闭 → 手填/重试 → 地址 → 查找电脑 → 更多操作', inspect:0,pair:0};
    console.log('Expo Web 独立浮层通过');

    stage = '设置页签、触控行尾与身份检查';
    await resize(app,844,390);
    const gear = await openApp('settings');
    nextScan = {candidates:[candidate]};
    await app.press(search,'Enter');
    await visible(app,first);
    await app.keyboard.press('Escape');
    await hidden(app,results);
    await focused(app,search);
    await app.press(search,'Enter');
    await visible(app,first);
    const landscape = await checkGeometry();
    await tapText(app,first,'Select');
    await hidden(app,results);
    await focused(app,address);
    assert.equal(await field(app,address),advertised);
    await includes(app,settings,candidate.name);
    await hidden(app,code);
    assert.deepEqual(requests.inspect,[]);
    await app.keyboard.press('Enter');
    await focused(app,code);
    await includes(app,settings,'TLS identity fingerprint');
    await app.fill(code,'041');
    await app.fill(address,edited);
    await hidden(app,code);
    assert.equal(await app.evaluate(selector => document.querySelector(selector).textContent.includes('TLS identity fingerprint'),settings),false);
    await app.press(address,'Enter');
    await focused(app,code);
    assert.equal(await field(app,code),'');
    await app.fill(code,'111111');
    await app.press(code,'Enter');
    await includes(app,settings,'six-digit code doesn’t match');
    await focused(app,code);
    assert.equal(binding,original);
    await includes(app,settings,original.deviceName);
    await app.fill(code,'041234');
    await app.press(code,'Enter');
    await hidden(app,code);
    await includes(app,settings,'Verified Mac');
    assert.equal(binding.address,edited);
    assert.deepEqual(requests.inspect,[advertised,edited]);
    assert.deepEqual(requests.pair,[{address:edited,verifiedPin:true},{address:edited,verifiedPin:true}]);
    assert.equal(requests.exchange,0);
    assert.deepEqual(requests.unexpected,[]);
    const microphoneRequests = await app.evaluate(() => window.egoMicrophoneRequests);
    assert.equal(microphoneRequests,0);
    await app.keyboard.press('Escape');
    await focused(app,gear);
    output.webSettings = {landscape, focus:'地址 → 配对码（核验后）→ 设置入口', advertised, edited,
      bindingAfterWrongCode:original.deviceName, bindingAfterCorrectCode:binding.deviceName, requests, microphoneRequests};
    console.log('Expo Web 设置页签通过');
    await writeFile(config.evidenceFile, JSON.stringify(output,null,2) + '\n');
  } finally {
    proxy.closeAllConnections();
    proxy.close();
    await app.cdp('Page.removeScriptToEvaluateOnNewDocument',{identifier:setup.identifier});
    await app.cdp('Emulation.setTouchEmulationEnabled',{enabled:false});
    await app.cdp('Emulation.clearDeviceMetricsOverride');
    await prototype.cdp('Emulation.clearDeviceMetricsOverride');
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
