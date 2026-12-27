// node review-devices.cjs <out> — V07, offline preview only.
'use strict';
const assert = require('node:assert/strict');
const {mkdirSync, writeFileSync} = require('node:fs');
const {join, resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium, webkit} = require('playwright');
assert.ok(process.argv[2], 'node review-devices.cjs <out>');
const out = resolve(process.argv[2]);
mkdirSync(out, {recursive:true});
const preview = pathToFileURL(join(__dirname, 'preview.html')).href + '?feedback=off';
const arrow = '#computer .chevron';
const icon = '#computer svg:not(.chevron)';
const rows = '#deviceList .deviceRow';
const desk = '#deviceList [data-device=desk]';

// Geometry is in viewport CSS pixels, including the offset of the desktop phone.
async function header(page, side) {
  const {buttons, glyphs, grip, phone} = await page.evaluate(() => {
    function box(selector) {
      const el = document.querySelector(selector);
      const {left, right, top, bottom, width, height} = el.getBoundingClientRect();
      const x = (left + right) / 2, y = (top + bottom) / 2;
      const hit = document.elementFromPoint(x,y)?.closest('button')?.id;
      const style = getComputedStyle(el);
      const visible = style.visibility === 'visible' && Number(style.opacity) > 0;
      return {selector, left, right, top, bottom, width, height, y, hit, visible};
    }
    const ids = ['#local','#computer','#reading','#settings'];
    return {buttons:ids.map(box).sort((a,b) => a.left-b.left),
      glyphs:ids.map(id => box(id+' svg:not(.chevron)')).concat(box('#computer .chevron')),
      grip:box('#divider'), phone:box('#home')};
  });
  assert.equal(buttons[side === 'left' ? 0 : 3].selector, '#settings');
  const controls = [...buttons, grip].sort((a,b) => a.left-b.left);
  assert.equal(controls[2].selector, '#divider');
  for (const [i, b] of controls.entries()) {
    assert.ok(!i || b.left >= controls[i-1].right - .1, 'overlap '+JSON.stringify(controls));
  }
  for (const b of controls) {
    assert.ok(b.width >= 44 && b.height >= 44, 'hit area '+JSON.stringify(b));
    assert.ok(b.left >= phone.left && b.right <= phone.right && b.top >= phone.top && b.bottom <= phone.bottom, b.selector);
  }
  for (const b of [...buttons, ...glyphs, grip]) {
    assert.ok(b.visible && b.width > 0 && b.height > 0 && Math.abs(b.y-buttons[0].y) <= 1, 'alignment '+JSON.stringify(b));
    assert.equal(b.hit, b.selector.split(' ')[0].slice(1), 'hit test '+b.selector);
  }
  assert.ok(Math.abs(grip.left+grip.right-phone.left-phone.right)<.1,'off-center divider');
  return {grip:grip.width, gaps:[grip.left-controls[1].right,controls[3].left-grip.right]};
}

async function geometry(page) {
  return page.evaluate(() => Object.fromEntries(['#destination','#local','#computer','#computer svg',
    '#computer .chevron','#divider','#reading','#settings','#hold','#draft','#summary','#text'].map(selector => {
    const {x,y,width,height} = document.querySelector(selector).getBoundingClientRect();
    return [selector,[x,y,width,height]];
  })));
}

async function compactPicker(page, current) {
  const menu = await page.locator('#devicePicker').evaluate(el => {
    const box = node => node.getBoundingClientRect();
    const {width,height,left,right,top,bottom} = box(el);
    const home = box(document.querySelector('#home'));
    const mic = box(document.querySelector('#glyph'));
    const micClear = mic.bottom<=top || mic.top>=bottom || mic.left>=right || mic.right<=left;
    const bounds = [...el.querySelectorAll('button')].map(box);
    const clear = bounds.every((b,i) => b.width>=44 && b.height>=44 && b.left>=left && b.right<=right &&
      b.top>=top && b.bottom<=bottom && bounds.slice(0,i).every(a => a.right<=b.left || a.bottom<=b.top));
    const actions = [...el.querySelectorAll('.pickerActions button')].map(button =>
      [button.getAttribute('aria-label'),button.title,button.innerText.trim(),button.querySelector('use').getAttribute('href')]);
    const items = [...el.querySelectorAll('.deviceRow')].map(row => {
      const label = row.querySelector('b'), dot = row.querySelector('.presence');
      const css = getComputedStyle(dot), check = getComputedStyle(row.querySelector('.check'));
      return {name:label.innerText, text:row.innerText.trim(), height:box(row).height,
        single:getComputedStyle(label).whiteSpace==='nowrap' && label.scrollWidth<=label.clientWidth &&
          label.clientHeight<=parseFloat(getComputedStyle(label).lineHeight)+1,
        online:!row.disabled, dot:box(dot).width>=7 && box(dot).height>=7 && css.visibility==='visible' &&
          (row.disabled ? css.borderStyle==='solid' && css.backgroundColor==='rgba(0, 0, 0, 0)' : css.backgroundColor!=='rgba(0, 0, 0, 0)'),
        slash:box(dot).width>=12 && getComputedStyle(dot,'::after').transform!=='none',
        pressed:row.getAttribute('aria-pressed'), checked:box(row.querySelector('.check')).width>0 && check.visibility==='visible' && Number(check.opacity)>0,
        detail:row.getAttribute('aria-description'), title:row.title};
    });
    return {width,height,clear,micClear,actions,items,visible:el.innerText.replace(/\s/g,''),
      description:el.getAttribute('aria-description'), inside:left>=home.left && right<=home.right && top>=home.top && bottom<=home.bottom};
  });
  const maxWidth = page.viewportSize().width===320 ? 132 : 164;
  const maxHeight = 68 + 46*Math.max(1,menu.items.length);
  assert.ok(menu.clear && menu.inside && menu.micClear && menu.width<=maxWidth && menu.height<=maxHeight,JSON.stringify(menu));
  assert.ok(menu.description.includes(current === 'local' ? '本地文稿' : current));
  assert.deepEqual(menu.actions,[['配对新电脑','配对新电脑','','#plus'],['连接设置','连接设置','','#gear']]);
  const selected = menu.items.filter(item=>item.checked).map(item=>item.name);
  assert.deepEqual(selected,current==='local'?[]:[current],'unique visible check mark');
  assert.equal(menu.visible,menu.items.map(row => row.name).join('') || '暂无已配对电脑');
  for (const item of menu.items) {
    assert.equal(item.text,item.name);
    assert.ok(item.dot && item.single && item.height<=46,JSON.stringify(item));
    assert.equal(item.slash,!item.online);
    assert.equal(item.pressed,String(current===item.name));
    assert.equal(item.checked,current===item.name);
    assert.ok(item.detail.startsWith(item.online?'在线':'离线') && /电脑光标处|面板文稿/.test(item.detail));
    assert.equal(item.title,item.name+' · '+item.detail);
  }
  return [menu.width,menu.height];
}

async function review(page, mobile, result, shot) {
  const $ = selector => page.locator(selector);
  const activate = target => {
    const el = typeof target === 'string' ? $(target) : target;
    return mobile ? el.tap() : el.click();
  };
  async function center(selector) {
    const rect = await $(selector).boundingBox();
    assert.ok(rect && rect.width && rect.height, 'missing '+selector);
    return [rect.x + rect.width/2, rect.y + rect.height/2];
  }
  async function point(selector) {
    const [x,y] = await center(selector);
    if (mobile) await page.touchscreen.tap(x,y);
    else await page.mouse.click(x,y);
  }
  const draft = () => $('#text p').allTextContents();
  const names = () => $(rows+' b').evaluateAll(els => els.map(el => el.innerText.trim()));
  const drafts = new Map([['local',[]]]);
  let current = 'local';
  result.menus = {};
  result.writes = [];
  async function route(open) {
    await $('#devicePicker').waitFor({state:open ? 'visible' : 'hidden'});
    assert.equal(await $('#computer').getAttribute('aria-expanded'), String(open));
    assert.equal(await $('#local').getAttribute('aria-pressed'), String(current === 'local'));
    assert.equal(await $('#computer').getAttribute('aria-pressed'), String(current !== 'local'));
    assert.equal(await $('#pickerBackdrop').isVisible(),open);
    assert.equal((await $('#computer').textContent()).trim(),'');
    const dims = await geometry(page);
    assert.deepEqual(dims['#computer'].slice(2),[54,44]);
    assert.deepEqual(dims['#computer svg'].slice(2),[21,21]);
    assert.deepEqual(dims[arrow].slice(2),[14,14]);
    assert.equal(await $(arrow).evaluate(el=>getComputedStyle(el).transform!=='none'),open);
    assert.ok(await $('#overlay').isHidden(), 'unexpected settings');
    assert.deepEqual(await draft(), drafts.get(current), 'draft of '+current);
    const label = await $('#computer').getAttribute('aria-label');
    if (current==='local') assert.equal(label,'选择或配对电脑');
    else assert.ok(label?.includes(current), 'expected '+current+', got '+label);
    if (open) {
      const count = await $(rows).count();
      result.menus[count] = await compactPicker(page,current);
    }
  }
  async function toggle(selector = arrow, open = true) {
    const before = await geometry(page);
    const label = await $('#computer').getAttribute('aria-label');
    await point(selector);
    await route(open);
    assert.equal(await $('#computer').getAttribute('aria-label'), label, 'route changed on toggle');
    assert.deepEqual(await geometry(page), before, 'picker moved or resized the page');
  }
  async function select(name) {
    const before = await geometry(page);
    if (name === 'local') await activate('#local');
    else {
      await toggle();
      const row = $(rows).filter({hasText:name});
      assert.equal((await row.locator('b').innerText()).trim(), name);
      await activate(row);
      assert.equal(await page.evaluate(() => document.activeElement.id),'computer');
    }
    current = name;
    await route(false);
    const after = await geometry(page);
    for (const key of ['#destination','#local','#computer','#computer svg',arrow,'#divider','#reading','#settings','#hold'])
      assert.deepEqual(after[key],before[key], 'shifted '+key);
  }

  // Even a start immediately followed by cancellation produces a live caption.
  async function expectIdle(action) {
    const watch = await $('#caption').evaluateHandle(el => {
      let started = false;
      const observer = new MutationObserver(records => {
        if (records.some(r => [...r.addedNodes].some(node => node.textContent))) started = true;
      });
      observer.observe(el, {childList:true});
      return () => { observer.disconnect(); return started; };
    });
    try {
      await action();
      await route(false);
      assert.equal(await watch.evaluate(stop => stop()), false, 'unexpected dictation');
      assert.equal(await $('#hold').getAttribute('aria-label'), '按住说话');
      assert.equal(await $('#caption').textContent(), '');
    } finally { await watch.dispose(); }
  }
  async function write(hold) {
    const previous = drafts.get(current);
    // Read all in-memory documents in addition to switching back through the UI.
    const readAll = () => page.evaluate(() => {
      const lines = entries => entries.map(p => p.text);
      const documents = {local:lines(drafts.local)};
      for (const device of computers) for (const mode of ['cursor','panel'])
        documents[device.name+'/'+mode] = lines(device[mode]);
      return documents;
    });
    const before = await readAll();
    const locked = async () => {
      await $('#caption').waitFor({state:'visible'});
      assert.equal(await $('header button:enabled,#divider:enabled,#devicePicker:visible').count(),0);
    };
    if (hold) {
      await page.mouse.move(...await center('#hold'));
      await page.mouse.down();
      try { await locked(); }
      finally { await page.mouse.up(); }
    } else {
      await activate('#tap');
      await locked();
      await activate(page.getByRole('button',{name:'停止',exact:true}));
    }
    await page.waitForFunction(n => document.querySelectorAll('#text p').length > n, previous.length);
    const next = await draft();
    assert.deepEqual(next.slice(0,-1), previous, 'one append to '+current);
    assert.equal(next.at(-1),['明早六点，去山顶看日出。','带上相机和三脚架。','等第一缕阳光照亮云海。'][previous.length%3]);
    const receipt = await $('#choice').innerText();
    const label = await $('#computer').getAttribute('aria-label');
    const target = current === 'local' ? '本地' : label.match(/光标|面板/)?.[0];
    assert.equal(receipt,{本地:'已写入本地文稿',光标:'已模拟写入电脑光标处',面板:'已模拟写入电脑面板'}[target]);
    const key = current==='local' ? current : current+'/'+(target==='光标'?'cursor':'panel');
    const documents = await readAll();
    assert.deepEqual(before[key],previous);
    assert.deepEqual(documents,{...before,[key]:next},'only the intended draft may change');
    result.writes.push({gesture:hold?'hold':'tap',key,receipt,documents});
    drafts.set(current,next);
    await route(false);
  }
  async function settings(name) {
    await toggle();
    await point('#manageComputers svg');
    await $('#knownComputers').waitFor({state:'visible'});
    assert.ok(await $('#devicePicker').isHidden());
    await $('#editComputer').selectOption({label:name});
  }

  result.step = 'local';
  await page.goto(preview);
  await route(false);
  result.header = await geometry(page);
  await $('#computer').focus();
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter'); // Auto-repeat must not choose the focused host.
  await page.keyboard.up('Enter');
  await route(true);
  await toggle(arrow,false);
  await shot('local');
  await toggle();
  await shot('local-menu');
  await page.keyboard.press('Escape');
  await route(false);
  assert.equal(await page.evaluate(() => document.activeElement.id),'computer');
  await write(false);
  for (const side of ['right','left']) {
    result.step = 'toolbar '+side;
    await header(page,side);
    for (const selector of [arrow,icon]) {
      await toggle(selector);
      await toggle(selector,false);
    }
    await point('#divider');
    await $('#text').waitFor({state:'visible'});
    await toggle();
    if (side === 'left') await shot('left-menu');
    await page.keyboard.press('Escape');
    await route(false);
    await toggle(icon);
    // The picker may have a backdrop. Tap the real mic coordinates through it.
    await expectIdle(() => point('#hold'));
    await point('#divider');
    await $('#summary').waitFor({state:'visible'});
    await point('#reading');
    await $('#text').waitFor({state:'visible'});
    assert.ok(await $('#hold').isHidden());
    await toggle();
    await page.keyboard.press('Escape');
    await route(false);
    assert.ok(await $('#hold').isHidden(), 'Escape also changed the layout');
    await point('#reading');
    await $('#summary').waitFor({state:'visible'});
    await point('#settings');
    await activate($('#tabs').getByRole('button',{name:'偏好设置'}));
    await $('#side').selectOption(side === 'right' ? 'left' : 'right');
    await activate('#exit');
    await route(false);
  }

  result.step = 'desk';
  await toggle();
  const initial = await names();
  assert.equal((await $(desk+' b').innerText()).trim(), '测试电脑');
  const laptop = initial[1];
  assert.ok(laptop && laptop !== '测试电脑', 'missing second computer');
  for (const name of ['测试电脑',laptop]) drafts.set(name,[]);
  await activate(desk);
  current = '测试电脑';
  await route(false);
  assert.deepEqual(await geometry(page),result.header,'selecting a computer displaced a control');
  await header(page,'right');
  await shot('selected');
  await toggle(icon);
  await shot('checked');
  await activate(desk);
  await route(false);
  await toggle(icon);
  await expectIdle(() => point('#tap'));
  await write(true);
  await shot('held');
  await write(false);
  await settings(current);
  await shot('manage');
  const deskMode = await $('#computerMode').inputValue();
  await activate('#exit');
  await route(false);

  result.step = 'laptop';
  await select(laptop);
  await header(page,'right');
  await toggle();
  await shot('laptop');
  await toggle(arrow,false);
  await write(false);
  await write(true);
  await write(false);
  await shot('written');
  for (const name of ['local','测试电脑',laptop]) await select(name);

  // Distinct default modes can conceal two computers sharing one document.
  await settings(laptop);
  const ownMode = await $('#computerMode').inputValue();
  assert.deepEqual([deskMode,ownMode],['cursor','panel']);
  result.step = 'same write mode';
  const original = drafts.get(laptop);
  await $('#computerMode').selectOption(deskMode);
  await activate('#exit');
  drafts.set(laptop,[]);
  await route(false);
  await write(true);
  await shot('same-mode');
  await select('测试电脑');
  await select(laptop);
  await settings(laptop);
  await $('#computerMode').selectOption(ownMode);
  drafts.set(laptop,original);
  await activate('#exit');
  await route(false);

  result.step = 'offline';
  await select('测试电脑');
  await settings(current);
  await $('#offline').check();
  await activate('#exit');
  await route(false);
  for (const selector of ['#hold','#tap']) {
    await expectIdle(() => point(selector));
    assert.match(await $('#choice').innerText(), /离线/);
  }
  await shot('offline');
  await toggle();
  assert.ok(await $(desk).isDisabled());
  await shot('offline-menu');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'manageComputers');
  await toggle(icon,false);
  await settings(current);
  await $('#offline').uncheck();
  await activate('#exit');
  await route(false);
  assert.equal(await $('#computer').getAttribute('aria-label'),'测试电脑 · 光标');
  await toggle();
  assert.ok(await $(desk).isEnabled());
  await shot('restored');
  await toggle(arrow,false);
  await settings(current);
  await $('#offline').check();
  await activate('#exit');
  await select('local');
  await toggle();
  assert.match(await $(desk).getAttribute('aria-description'), /离线/);
  await shot('unavailable');
  await point(desk);
  await route(true);
  await page.keyboard.press('Escape');
  await route(false);
  await settings('测试电脑');
  await $('#offline').uncheck();
  await activate('#exit');
  await route(false);
  await select('测试电脑');
  await select(laptop);
  await settings('测试电脑');
  await $('#computerMode').selectOption('panel');
  await $('#offline').check();
  await activate('#exit');
  await route(false);
  await settings('测试电脑');
  assert.equal(await $('#computerMode').inputValue(),'panel');
  assert.ok(await $('#offline').isChecked());
  await $('#computerMode').selectOption('cursor');
  await $('#offline').uncheck();
  await activate('#exit');
  await route(false);

  result.step = 'pair code';
  await toggle();
  await point('#pairComputer svg');
  await $('#pairing').waitFor({state:'visible'});
  await shot('pair');
  assert.ok(await $('#devicePicker').isHidden());
  await activate('#nearby button');
  await activate('#cancelPair');
  await route(true);
  assert.deepEqual(await names(),initial);
  await point('#pairComputer svg');
  const nearby = $('#nearby button').first();
  const newName = (await nearby.innerText()).trim();
  assert.ok(newName && !initial.includes(newName), 'expected an unpaired computer');
  await activate(nearby);
  await $('#pairCode').waitFor({state:'visible'});
  const code = (await $('#codeHint').innerText()).match(/[0-9]{6}/)?.[0];
  assert.ok(code, 'missing six-digit demo code');
  async function submit(value) {
    await $('#pairCode').fill(value);
    await activate('#codeForm button[type=submit]');
  }
  await submit(code === '000000' ? '111111' : '000000');
  await $('#codeError').waitFor({state:'visible'});
  assert.ok((await $('#codeError').innerText()).trim() && await $('#pairCode').isVisible());
  assert.deepEqual(await draft(), drafts.get(current));
  await shot('wrong-code');

  result.step = 'pair retry';
  const paired = [...initial,newName].sort();
  await submit(code);
  await route(true);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.device),'study');
  assert.deepEqual((await names()).sort(), paired);
  await shot('paired');
  await toggle(arrow,false);
  await toggle(icon);
  await activate('#pairComputer');
  await $('#pairing').waitFor({state:'visible'});
  assert.ok(await $('#nearby button').isHidden());
  assert.match(await $('#pairing p').first().innerText(), /已配对/);
  await activate('#cancelPair');
  await route(true);
  assert.deepEqual((await names()).sort(), paired);
  await activate('#manageComputers');
  await $('#editComputer').waitFor({state:'visible'});
  assert.deepEqual((await $('#editComputer option').allTextContents()).sort(), paired);
  await activate('#exit');
  await route(false);
  result.step = 'new computer';
  drafts.set(newName,[]);
  await select(newName);
  await write(false);
  await toggle();
  assert.equal(await page.evaluate(() => document.activeElement.querySelector('b')?.textContent),newName);
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowDown');
  await route(true);
  await shot('keyboard');
  await page.keyboard.press('Enter');
  current = laptop;
  await route(false);
  for (const name of drafts.keys()) await select(name);
  result.paragraphs = Object.fromEntries([...drafts].map(([name,d]) => [name,d.length]));

  // Both launchers also work without an existing selection or a paired host.
  result.pairing = ['list-2'];
  for (const [entry,count] of [['settings',2],['list',0],['settings',0]]) {
    result.step = entry+'-'+count;
    await page.goto(preview+'&paired='+count);
    current = 'local';
    drafts.set(current,[]);
    const fromList = entry==='list';
    const start = fromList ? '#pairComputer' : '#findComputer';
    if (fromList) {
      await toggle();
      await shot('empty');
      await point('#manageComputers svg');
      assert.ok(await $('#deviceOptions').isHidden());
      await activate('#exit');
      await toggle();
    } else {
      await point('#settings');
      await activate($('#tabs').getByRole('button',{name:'电脑连接'}));
      assert.equal(await $('#deviceOptions').isVisible(),Boolean(count));
      if (!count) await shot('empty-settings');
    }
    await activate(start);
    await activate(nearby);
    await activate('#cancelPair');
    if (fromList) await route(true);
    else assert.equal(await page.evaluate(()=>document.activeElement.id),'findComputer');
    assert.equal(await $(fromList?rows:'#editComputer option').count(),count);
    await activate(start);
    await activate(nearby);
    await submit('999999');
    assert.ok(await $('#codeError').isVisible());
    assert.equal(await page.evaluate(()=>document.activeElement.id),'pairCode');
    await submit(code);
    await route(true);
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.device),'study');
    const expected = [...initial.slice(0,count),newName];
    assert.deepEqual(await names(),expected);
    if (!count && !fromList) await shot('first-pair');
    await activate('#manageComputers');
    assert.deepEqual(await $('#editComputer option').allTextContents(),expected);
    await activate('#findComputer');
    assert.ok(await $('#nearby button').isHidden());
    await activate('#cancelPair');
    assert.ok(await $('#knownComputers').isVisible());
    await activate('#exit');
    await route(false);
    await toggle();
    assert.deepEqual(await names(),expected);
    await activate('[data-device=study]');
    current = newName;
    drafts.set(current,[]);
    await route(false);
    result.pairing.push(result.step);
  }

  result.safe = {};
  for (const side of ['right','left']) {
    result.step = 'safe '+side;
    await page.goto(preview+'&side='+side);
    const insets = () => $('#phone').evaluate(phone => {
      for (const [side,value] of Object.entries({t:18,b:12,l:8,r:4})) phone.style.setProperty('--safe-'+side,value+'px');
    });
    await insets();
    current = 'local';
    drafts.set('local',[]);
    drafts.set('测试电脑',[]);
    const before = await header(page,side);
    await select('测试电脑');
    result.safe[side] = await header(page,side);
    assert.deepEqual(result.safe[side],before);
    await toggle(icon);
    await shot('safe-'+side);
    await toggle(arrow,false);
    await page.goto(preview+'&layout=split&sample=long&side='+side);
    await insets();
    current = 'local';
    const long = await draft();
    assert.equal(long.length,11);
    for (const name of ['local','测试电脑',laptop]) drafts.set(name,long);
    await $('#text').evaluate(el=>{el.scrollTop=el.scrollHeight;});
    const scroll = await $('#text').evaluate(el=>el.scrollTop);
    assert.ok(scroll>0);
    await toggle(icon);
    await toggle(arrow,false);
    assert.equal(await $('#text').evaluate(el=>el.scrollTop),scroll);
    await select(laptop);
    await toggle(arrow);
    await shot('long-'+side);
    await expectIdle(() => point('#hold'));
    await select('测试电脑');
    await select('local');
  }
}

const report = {};
let active;
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,async () => {
  try { await active?.close(); } finally { process.exit(130); }
});
async function run(engine, shots) {
  const browser = active = await engine.launch();
  try {
    for (const [width,height] of [[320,568],[390,844],[1152,900]]) {
      const id = engine.name()+'-'+width+'x'+height;
      const result = report[id] = {ok:false, version:browser.version()};
      const mobile = width !== 1152;
      const page = await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce'});
      const issues = [];
      const shot = async stage => {
        if (!shots[width].includes(stage) && stage !== 'error') return;
        const file = id+'-'+stage+'.png';
        await page.screenshot({path:join(out,file)});
        (result.files ??= []).push(file);
      };
      try {
        page.setDefaultTimeout(5000);
        page.on('pageerror', e => issues.push(String(e)));
        page.on('console', msg => { if (msg.type() === 'error') issues.push(msg.text()); });
        page.on('requestfailed', req => issues.push(req.failure()?.errorText+' '+req.url()));
        page.on('websocket', socket => issues.push(socket.url()));
        await page.route(/^https?:/, route => {
          issues.push(route.request().url());
          return route.abort();
        });
        await review(page,mobile,result,shot);
        assert.deepEqual(issues,[], 'network or page error');
        result.ok = true;
        delete result.step;
      } catch (error) {
        result.error = error.message.slice(0,450);
        if (issues.length) result.issues = issues.slice(0,3);
        await shot('error').catch(() => {});
        process.exitCode = 1;
      } finally { await page.close(); }
    }
  } finally { await browser.close(); active = null; }
}
(async () => {
  try {
    await run(chromium,{320:['checked','safe-left','empty','unavailable'],
      390:['local','local-menu','selected','checked','held','pair','wrong-code','first-pair','same-mode','keyboard'],1152:['written']});
    await run(webkit,{320:['manage','paired','long-right','empty-settings'],
      390:['offline','offline-menu','restored','laptop'],1152:['left-menu','long-left']});
  } finally {
    writeFileSync(join(out,'devices.json'), JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report));
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
