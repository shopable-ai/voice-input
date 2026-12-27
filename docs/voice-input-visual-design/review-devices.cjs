// node review-devices.cjs <out> — V07 single-column menu, default phone only.
'use strict';
const assert = require('node:assert/strict');
const {mkdirSync, writeFileSync} = require('node:fs');
const {join, resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const preview = pathToFileURL(join(__dirname, 'preview.html')).href;
const computer = '#computer';
const icon = '#computer svg';
const rows = '#deviceList .deviceRow';
const desk = '#deviceList [data-device=desk]';
const configured = '#configuredComputers [data-device]';
const configuredRow = id => configured+'[data-device="'+id+'"]';
const code = '028461';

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
      glyphs:ids.map(id => box(id+' svg')),
      grip:box('#divider'), phone:box('#home')};
  });
  assert.equal(buttons[side === 'left' ? 0 : buttons.length-1].selector, '#settings');
  const controls = [...buttons, grip].sort((a,b) => a.left-b.left);
  const dividerIndex = 2;
  assert.equal(controls[dividerIndex].selector, '#divider');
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
  return {grip:grip.width, gaps:[grip.left-controls[dividerIndex-1].right,controls[dividerIndex+1].left-grip.right]};
}

async function geometry(page) {
  return page.evaluate(() => Object.fromEntries(['#destination','#local','#computer','#computer svg',
    '#divider','#reading','#settings','#hold','#draft','#summary','#text'].map(selector => {
    const {x,y,width,height} = document.querySelector(selector).getBoundingClientRect();
    return [selector,[x,y,width,height]];
  })));
}

async function compactPicker(page, current) {
  const menu = await page.locator('#devicePicker').evaluate(el => {
    const box = node => node.getBoundingClientRect();
    const {width,height,left,right,top,bottom} = box(el);
    const home = box(document.querySelector('#home'));
    const micClear = ['#hold','#tap'].every(selector => {
      const mic = box(document.querySelector(selector));
      return mic.bottom<=top || mic.top>=bottom || mic.left>=right || mic.right<=left;
    });
    const list = el.querySelector('#deviceList');
    const devices = [...list.querySelectorAll('.deviceRow')];
    const actionButtons = [...el.querySelectorAll('button:not(.deviceRow)')];
    const plus = box(el.querySelector('#manageComputers'));
    const content = box(devices.length ? list : el.querySelector('#deviceNotice'));
    const bounds = devices.map(box);
    const inside = b => b.left>=left-.1 && b.right<=right+.1 && b.top>=top-.1 && b.bottom<=bottom+.1;
    const vertical = bounds.every((b,i) => b.width>=44 && b.height>=44 &&
      b.left>=content.left-.1 && b.right<=content.right+.1 && Math.abs(b.left-bounds[0].left)<.1 &&
      Math.abs(b.width-bounds[0].width)<.1 && (!i || bounds[i-1].bottom<=b.top+.1));
    const below = content.bottom<=plus.top+.1 && Math.abs(plus.left+plus.right-left-right)<1;
    const targets = [...devices,...actionButtons].map(button => {
      const {left,top,width,height} = box(button);
      const hit = document.elementFromPoint(left+width/2,top+height/2)?.closest('button') === button;
      return {name:button.getAttribute('aria-label') || button.innerText.trim(),width,height,hit};
    });
    const clear = inside(content) && content.width>0 && (devices.length ? content.height>=44 : content.height>0) &&
      below && plus.width>=44 && plus.height>=44 && inside(plus);
    const scroll = list.scrollTop;
    const overflow = list.scrollHeight>list.clientHeight;
    if (overflow) list.scrollTop = list.scrollHeight;
    const scrollable = list.scrollWidth<=list.clientWidth && el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight &&
      (!overflow || (/^(auto|scroll)$/.test(getComputedStyle(list).overflowY) && list.scrollTop>0 &&
        box(devices.at(-1)).bottom<=content.bottom+1 && box(actionButtons[0]).top===plus.top));
    list.scrollTop = scroll;
    const actions = actionButtons.map(button =>
      [button.getAttribute('aria-label'),button.title,button.innerText.trim(),button.querySelector('use').getAttribute('href')]);
    const items = devices.map(row => {
      const label = row.querySelector('b'), dot = row.querySelector('.presence');
      const css = getComputedStyle(dot), style = getComputedStyle(row);
      return {name:label.innerText, text:row.innerText.trim(), height:box(row).height,
        single:getComputedStyle(label).whiteSpace==='nowrap' && label.scrollWidth<=label.clientWidth &&
          label.clientHeight<=parseFloat(getComputedStyle(label).lineHeight)+1,
        online:!row.disabled, dot:box(dot).width>=7 && box(dot).height>=7 && css.visibility==='visible' &&
          (row.disabled ? css.borderStyle==='solid' && css.backgroundColor==='rgba(0, 0, 0, 0)' : css.backgroundColor!=='rgba(0, 0, 0, 0)'),
        slash:box(dot).width>=12 && getComputedStyle(dot,'::after').transform!=='none',
        pressed:row.getAttribute('aria-pressed'), hasCheck:!!row.querySelector('.check'),
        fill:style.backgroundColor, border:style.borderTopColor, hasBorder:style.borderTopStyle==='solid' && parseFloat(style.borderTopWidth)>0,
        detail:row.getAttribute('aria-description'), title:row.title};
    });
    return {width,height,vertical,clear,micClear,scrollable,actions,items,targets,visible:el.innerText.replace(/\s/g,''),
      description:el.getAttribute('aria-description'), inside:left>=home.left && right<=home.right && top>=home.top && bottom<=home.bottom};
  });
  assert.ok(menu.vertical && menu.clear && menu.inside && menu.micClear && menu.scrollable,JSON.stringify(menu));
  assert.ok(menu.description.includes(current === 'local' ? '本地文稿' : current));
  assert.deepEqual(menu.actions,[['添加或管理电脑','电脑连接设置','','#plus']]);
  const selected = menu.items.filter(item=>item.pressed==='true');
  assert.deepEqual(selected.map(item=>item.name),current==='local'?[]:[current],'unique selected row');
  for (const row of selected) {
    assert.ok(row.hasBorder && row.fill!=='rgba(0, 0, 0, 0)', 'selected row needs a fill and border');
    for (const other of menu.items.filter(item=>item.pressed==='false')) {
      assert.notEqual(row.fill,other.fill,'selected row fill');
      assert.notEqual(row.border,other.border,'selected row border');
    }
  }
  assert.equal(menu.visible,menu.items.map(row => row.name).join('') || '暂无已配对电脑');
  for (const item of menu.items) {
    assert.equal(item.text,item.name);
    assert.ok(item.dot && item.single && item.height>=44,JSON.stringify(item));
    assert.equal(item.slash,!item.online);
    assert.equal(item.pressed,String(current===item.name));
    assert.equal(item.hasCheck,false);
    assert.equal(item.detail,item.online?'在线':'离线');
    assert.equal(item.title,item.name+' · '+item.detail);
  }
  return {size:[menu.width,menu.height],targets:menu.targets};
}

async function review(page, result, {mobile=true, historical=false, shot=async () => {}} = {}) {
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
  async function tapAt([x,y]) {
    if (mobile) await page.touchscreen.tap(x,y);
    else await page.mouse.click(x,y);
  }
  async function point(selector) { await tapAt(await center(selector)); }
  async function clickBlank() {
    const position = await $('#home').evaluate(home => {
      const {left,right,top,height} = home.getBoundingClientRect();
      for (const x of [left+4,right-4]) for (const fraction of [.25,.5,.75]) {
        const y = top+height*fraction;
        const hit = document.elementFromPoint(x,y);
        if (home.contains(hit) && !hit.closest('button,a,#text,#devicePicker')) return [x,y];
      }
      return null;
    });
    assert.ok(position, 'no blank space outside the picker');
    await tapAt(position);
  }
  const draft = () => $('#text p').allTextContents();
  const names = () => $(rows+' b').evaluateAll(els => els.map(el => el.innerText.trim()));
  const drafts = new Map([['local',[]]]);
  const initial = ['测试电脑','随行电脑'];
  const initialIds = ['desk','laptop'];
  let current, remembered, pairedNames, deskOffline;
  async function visit(query = '') {
    await page.goto(preview+(historical ? '?feedback=off' : '')+query);
    resetSession();
  }
  function resetSession() {
    current = 'local';
    remembered = null;
    const count = new URL(page.url()).searchParams.get('paired');
    pairedNames = initial.slice(0,Number(count ?? initial.length));
    deskOffline = false;
    drafts.set('local',[]);
  }
  function expectCurrent(name) {
    current = name;
    if (name !== 'local') remembered = name;
  }
  const readAll = () => page.evaluate(() => {
    const lines = entries => entries.map(p => p.text);
    return {local:lines(localDraft), ...Object.fromEntries(computers.map(device =>
      [device.name,lines(device.received)]))};
  });
  const documentAppearance = () => page.$$eval('#draft,#summary', els => els.map(el => {
    const {opacity,filter} = getComputedStyle(el);
    return [opacity,filter];
  }));
  result.menus = {};
  result.writes = [];
  async function destination() {
    assert.equal(await $('#local').getAttribute('aria-pressed'), String(current === 'local'));
    assert.equal(await $('#computer').getAttribute('aria-pressed'), String(current !== 'local'));
    assert.deepEqual(await draft(), drafts.get('local'), 'only the phone draft is shown');
    assert.equal(await $('#draft').getAttribute('aria-label'),'本地文稿');
    const label = await $('#computer').getAttribute('aria-label');
    const offline = name => name === '测试电脑' && deskOffline;
    const shortcut = remembered ?? pairedNames.find(name => !offline(name));
    const expected = current === 'local' ?
      (shortcut && !offline(shortcut) ? '切换到'+shortcut : '选择或配对电脑') :
      current+(offline(current) ? '（离线）' : '');
    assert.equal(label,expected);
    if (current === 'local') assert.equal(await $(computer).getAttribute('title'),expected);
  }
  async function route(open) {
    // A selection must close immediately, before the idle timeout could hide a missed click.
    assert.equal(await $('#devicePicker').isVisible(),open,'picker visibility');
    assert.equal(await $('#devicePicker').getAttribute('role'),'dialog');
    assert.equal(await $(computer).getAttribute('aria-expanded'), String(open));
    assert.equal(await $(computer).getAttribute('aria-controls'),'devicePicker');
    assert.equal(await $('#pickerBackdrop').count(),0);
    assert.equal((await $('#computer').textContent()).trim(),'');
    assert.equal(await $('#computerMenu').count(),0);
    assert.equal(await $(icon).count(),1);
    assert.equal(await $(icon+' use').getAttribute('href'),'#screen');
    const dims = await geometry(page);
    assert.deepEqual(dims[computer].slice(2),[44,44]);
    assert.deepEqual(dims[icon].slice(2),[21,21]);
    assert.ok(await $('#overlay').isHidden(), 'unexpected settings');
    assert.ok(await $('#connectionOverlay').isHidden(), 'unexpected computer management sheet');
    assert.ok(await $('#scanOverlay').isHidden(), 'unexpected scan overlay');
    await destination();
    if (open) {
      assert.deepEqual(await names(),pairedNames,'paired devices in list order');
      const menu = await compactPicker(page,current);
      result.menus[pairedNames.length] = menu.size;
      if (!historical) {
        assert.deepEqual(menu.targets.map(row => row.name),[...initial,'添加或管理电脑']);
        assert.ok(menu.targets.every(row => row.hit),'each row must receive its center tap');
        assert.equal(await $('#state').innerText(),'发往'+current);
        result.targets = menu.targets;
      }
    }
  }
  async function toggle(open = true, {key,receiver} = {}) {
    const before = await geometry(page), appearance = await documentAppearance(), documents = await readAll();
    if (key) await $(computer).press(key);
    else await point(computer);
    if (receiver) expectCurrent(receiver);
    await route(open);
    assert.deepEqual(await geometry(page), before, 'picker moved or resized the page');
    assert.deepEqual(await documentAppearance(),appearance,'picker dimmed or blurred the draft');
    assert.deepEqual(await readAll(),documents,'picker toggle changed a draft or receiver queue');
  }
  const openWithoutSwitching = () => toggle(true,{key:'ArrowDown'});
  async function select(name) {
    const before = await geometry(page);
    if (name === 'local') await activate('#local');
    else {
      if (!(await $('#devicePicker').isVisible())) await openWithoutSwitching();
      const row = $(rows).filter({hasText:name});
      assert.equal((await row.locator('b').innerText()).trim(), name);
      await activate(row);
      await focused(computer);
    }
    expectCurrent(name);
    await route(false);
    const after = await geometry(page);
    for (const key of ['#destination','#local',computer,icon,'#divider','#reading','#settings','#hold'])
      assert.deepEqual(after[key],before[key], 'shifted '+key);
  }

  // Even a start immediately followed by cancellation produces a live caption.
  async function expectIdle(action, open = false) {
    const before = await readAll();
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
      await route(open);
      assert.equal(await watch.evaluate(stop => stop()), false, 'unexpected dictation');
      assert.equal(await $('#hold').getAttribute('aria-label'), '按住说话');
      assert.equal(await $('#caption').textContent(), '');
      assert.deepEqual(await readAll(),before,'unexpected write');
    } finally { await watch.dispose(); }
  }
  async function write(hold) {
    const previous = drafts.get(current);
    const before = await readAll();
    const locked = async () => {
      await $('#caption').waitFor({state:'visible'});
      assert.equal(await $('header button:enabled,#divider:enabled,#devicePicker:visible').count(),0);
      assert.equal(await $(computer).getAttribute('aria-expanded'),'false');
    };
    if (hold) {
      await page.mouse.move(...await center('#hold'));
      await page.mouse.down();
      try { await locked(); }
      finally { await page.mouse.up(); }
    } else {
      await point('#tap');
      await locked();
      await activate(page.getByRole('button',{name:'停止',exact:true}));
    }
    const deliveries = await readAll();
    const next = deliveries[current];
    assert.deepEqual(next.slice(0,-1), previous, 'one new segment for '+current);
    assert.equal(next.at(-1),['明早六点，去山顶看日出。','带上相机和三脚架。','等第一缕阳光照亮云海。'][previous.length%3]);
    const receipt = await $('#choice').innerText();
    assert.equal(receipt,current==='local'?'已写入本地文稿':'已模拟发送到'+current);
    assert.deepEqual(before[current],previous);
    assert.deepEqual(deliveries,{...before,[current]:next},'only the intended destination may change');
    result.writes.push({gesture:hold?'hold':'tap',receiver:current,receipt,deliveries});
    drafts.set(current,next);
    await route(false);
    // The next picker check compares the mic bounds before and after opening.
    await $('#hold').evaluate(el => Promise.all(el.getAnimations()
      .filter(animation => animation.transitionProperty === 'scale').map(animation => animation.finished)));
  }
  const configuredIds = () => $(configured).evaluateAll(els => els.map(el => el.dataset.device));
  const editControl = id => configuredRow(id)+' .configuredEdit';
  const targetControl = id => configuredRow(id)+' .configuredTarget';
  const candidate = '#nearby button[data-device="study"]';
  async function focused(selector) {
    assert.ok(await $(selector).evaluate(el => document.activeElement === el), 'expected focus on '+selector);
  }
  async function management(entry) {
    const parent = entry === 'list' ? '#connectionOverlay' : '#overlay';
    const other = entry === 'list' ? '#overlay' : '#connectionOverlay';
    await $(parent+' #connections').waitFor({state:'visible'});
    assert.ok(await $(other).isHidden());
    assert.ok(await $('#devicePicker').isHidden());
    assert.equal(await $(computer).getAttribute('aria-expanded'),'false');
    for (const selector of ['#connectionInfo','#findComputer','#manualComputer'])
      assert.ok(await $('#connections '+selector).isVisible(), 'missing '+selector);
    await destination();
  }
  async function configuredList(ids) {
    assert.deepEqual(await configuredIds(),ids);
    for (const id of ids) {
      assert.ok(await $(targetControl(id)).isVisible());
      assert.ok(await $(editControl(id)).isVisible());
      const row = $(targetControl(id));
      assert.match(await row.innerText(),/192\.168\.1\.\d+:8088/);
      assert.doesNotMatch(await row.innerText(),/在线|离线|面板|文稿|光标/);
      assert.match(await row.getAttribute('aria-description'),/^(在线|离线)$/);
      assert.equal(await row.locator(':scope > svg').count(),1);
      assert.equal(await row.locator(':scope > svg use').getAttribute('href'),'#screen');
      assert.ok(await row.evaluate(el => {
        const name = el.querySelector('strong').getBoundingClientRect();
        const address = el.querySelector('.deviceAddress').getBoundingClientRect();
        return address.left >= name.right && Math.abs(name.bottom - address.bottom) < 5;
      }), 'device name and address should share a line');
    }
  }
  async function managementList(entry, ids) {
    await management(entry);
    assert.ok(await $('#scanOverlay').isHidden() && await $('#codeForm').isHidden());
    assert.equal((await $('#findComputer').innerText()).trim(),'查找电脑');
    assert.equal((await $('#manualComputer').innerText()).trim(),'手动添加');
    await configuredList(ids);
    if (entry === 'list') {
      const close = $('#connectionOverlay #closeConnection');
      assert.ok(await close.isVisible());
      assert.ok(await close.evaluate(el => el.closest('[role="dialog"][aria-modal="true"]') !== null),
        'computer management sheet must be modal');
    }
  }
  async function openManagement() {
    await openWithoutSwitching();
    await point('#manageComputers svg');
    await management('list');
    assert.ok(await $('#scanOverlay').isHidden());
  }
  async function closeManagement(entry) {
    if (entry === 'list') {
      await activate('#closeConnection');
      await route(true);
      await focused('#manageComputers');
    } else {
      await activate('#exit');
      await route(false);
      await focused('#settings');
    }
  }
  async function closeManagePicker() {
    await closeManagement('list');
    await toggle(false);
  }
  async function editComputer(id) {
    await activate(editControl(id));
    await inlineForm('list');
    assert.ok(await $('#offline').isVisible());
    assert.ok(await $('#deviceName').isVisible() && await $('#deviceAddress').isVisible());
    assert.equal(await $('#codeForm select').count(),0);
    assert.doesNotMatch(await $('#codeForm').innerText(),/写入位置|面板|文稿|光标/);
  }
  async function saveDeskOffline(offline) {
    await $('#offline').setChecked(offline);
    await activate('#codeForm #saveComputer');
    await $('#codeForm').waitFor({state:'hidden'});
    deskOffline = offline;
    await management('list');
    await closeManagePicker();
  }
  async function inlineForm(entry) {
    await management(entry);
    assert.ok(await $('#scanOverlay').isHidden());
    await $('#connections #codeForm').waitFor({state:'visible'});
    assert.ok(await $('#codeForm #saveComputer[type=submit]').isVisible());
  }
  async function scan(entry, paired) {
    await management(entry);
    await $('#scanOverlay').waitFor({state:'visible'});
    assert.ok(await $('#scanOverlay').evaluate(el => el.contains(document.activeElement)), 'expected focus in scan overlay');
    assert.ok(await $('#codeForm').isHidden());
    for (const selector of ['#scanCount','#rescan','#closeScan',candidate])
      assert.ok(await $('#scanOverlay '+selector).isVisible(), 'missing '+selector);
    assert.ok((await $('#scanCount').innerText()).trim(), 'missing scan count');
    const found = $(candidate);
    assert.equal(await found.isDisabled(),paired);
    const details = await found.innerText();
    assert.match(details,/书房电脑/);
    if (paired) assert.match(details,/已配置/);
    else {
      assert.match(details,/选择/);
      assert.match(details,/(?:[0-9]{1,3}[.]){3}[0-9]{1,3}|[a-z0-9-]+[.]local/i, 'candidate address');
    }
  }
  async function closeScan(entry, ids) {
    await activate('#closeScan');
    await managementList(entry,ids);
    await focused('#findComputer');
  }
  async function chooseCandidate(entry, ids) {
    await activate(candidate);
    await inlineForm(entry);
    await focused('#pairCode');
    await configuredList(ids);
  }
  async function cancelForm(entry, ids, source) {
    await activate('#cancelPair');
    await managementList(entry,ids);
    await focused(source);
  }
  async function submit(value) {
    await $('#pairCode').fill(value);
    await activate('#codeForm #saveComputer');
  }
  async function wrongCode(entry, ids, value) {
    await submit(value);
    await inlineForm(entry);
    await $('#codeError').waitFor({state:'visible'});
    assert.ok((await $('#codeError').innerText()).trim());
    await focused('#pairCode');
    await configuredList(ids);
  }
  async function addComputer(entry, ids) {
    await submit(code);
    pairedNames.push('书房电脑');
    await managementList(entry,[...ids,'study']);
    await focused(editControl('study'));
    assert.equal(await $(targetControl('study')).getAttribute('aria-pressed'),'false');
    assert.ok(await $(targetControl('study')).isEnabled());
  }

  if (!historical) {
    result.step = 'single-column menu';
    await visit();
    await route(false);
    await toggle(true,{receiver:initial[0]});
    await shot('computer');
    result.step = 'add or manage computers';
    await expectIdle(async () => {
      await point('#manageComputers svg');
      await managementList('list',initialIds);
      result.management = await $('#connectionTitle').innerText();
      assert.equal(result.management,'电脑连接');
      await shot('connections');
      await activate('#findComputer');
      await scan('list',false);
      result.discovery = await $('#scanTitle').innerText();
      assert.equal(result.discovery,'发现的电脑');
      await shot('discovery');
      await closeScan('list',initialIds);
      assert.equal(await $('#connectionInfo').innerText(),'下一段去向 · '+current);
      await closeManagement('list');
    },true);
    await expectIdle(async () => {
      await point('#settings');
      assert.ok(await $('#simulationNotice').isVisible());
      await activate($('#tabs').getByRole('button',{name:'电脑连接'}));
      await managementList('settings',initialIds);
      assert.equal(await $('#connectionInfo').innerText(),'下一段去向 · '+current);
      await shot('settings');
      await closeManagement('settings');
    });
    result.destination = await $('#state').innerText();
    result.documents = await readAll();
    assert.deepEqual(result.documents,{local:[],测试电脑:[],随行电脑:[]});
    return;
  }

  // Keep the wider historical scenarios independent of the default phone check.
  result.step = 'first online and reload';
  await visit();
  await openManagement();
  await editComputer('desk');
  await saveDeskOffline(true);
  await toggle(true,{receiver:initial[1]});
  await page.reload();
  resetSession();

  result.step = 'local';
  await route(false);
  result.header = await geometry(page);
  await $('#computer').focus();
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter'); // Auto-repeat must not choose the focused host.
  await page.keyboard.up('Enter');
  expectCurrent('测试电脑');
  await route(true);
  await page.keyboard.press('Escape');
  await route(false);
  await focused('#computer');
  await select('local');
  await shot('local');
  await openWithoutSwitching();
  await shot('local-menu');
  await page.keyboard.press('Escape');
  await route(false);
  await focused(computer);
  await write(false);
  for (const side of ['right','left']) {
    result.step = 'toolbar '+side;
    await header(page,side);
    await toggle(true,{receiver:'测试电脑'});
    await toggle(false);
    await select('local');
    await openWithoutSwitching();
    await toggle(false);
    await focused(computer);
    await point('#divider');
    await $('#text').waitFor({state:'visible'});
    await openWithoutSwitching();
    if (side === 'left') await shot('left-menu');
    await page.keyboard.press('Escape');
    await route(false);
    await openWithoutSwitching();
    await expectIdle(clickBlank);
    await point('#divider');
    await $('#summary').waitFor({state:'visible'});
    await point('#reading');
    await $('#text').waitFor({state:'visible'});
    assert.ok(await $('#hold').isHidden());
    await openWithoutSwitching();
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
  await openWithoutSwitching();
  assert.equal((await $(desk+' b').innerText()).trim(), '测试电脑');
  const laptop = initial[1];
  assert.ok(laptop && laptop !== '测试电脑', 'missing second computer');
  for (const name of ['测试电脑',laptop]) drafts.set(name,[]);
  const beforeSelection = await geometry(page);
  await activate(desk);
  await focused(computer);
  expectCurrent('测试电脑');
  await route(false);
  const afterSelection = await geometry(page);
  assert.deepEqual(afterSelection,beforeSelection,'selecting a computer displaced a control');
  await header(page,'right');
  await shot('selected');
  await toggle();
  await shot('checked');
  await activate(desk);
  await focused('#computer');
  await route(false);
  await toggle();
  await write(true);
  await shot('held');
  await select('local');
  await toggle(true,{receiver:'测试电脑'});
  await write(false);
  result.step = 'manage';
  await openManagement();
  await managementList('list',initialIds);
  await shot('manage');
  assert.equal(await $(targetControl('desk')).getAttribute('aria-pressed'),'true');
  assert.equal(await $(targetControl('laptop')).getAttribute('aria-pressed'),'false');
  await editComputer('desk');
  await shot('receiver-edit');
  await $('#offline').check();
  await cancelForm('list',initialIds,editControl('desk'));
  await editComputer('desk');
  assert.ok(!(await $('#offline').isChecked()));
  await cancelForm('list',initialIds,editControl('desk'));
  await activate('#manualComputer');
  await inlineForm('list');
  await $('#deviceAddress').fill('192.168.1.101:9090');
  await $('#deviceName').fill('同 IP 测试');
  await submit(code);
  assert.match(await $('#codeError').innerText(),/已配置/);
  await configuredList(initialIds);
  await cancelForm('list',initialIds,'#manualComputer');
  await closeManagePicker();

  result.step = 'laptop';
  await select('local');
  await toggle(true,{receiver:'测试电脑'});
  await select(laptop);
  await header(page,'right');
  await toggle();
  await shot('laptop');
  await toggle(false);
  await select('local');
  await toggle(true,{key:'Enter',receiver:laptop});
  await toggle(false);
  await select('local');
  await toggle(true,{receiver:laptop});
  await write(false);
  await write(true);
  await write(false);
  await shot('written');
  for (const name of ['local','测试电脑',laptop]) await select(name);

  result.step = 'receiver isolation';
  await select(laptop);
  await write(true);
  await shot('receiver-isolation');
  await select('测试电脑');
  await select(laptop);

  result.step = 'offline';
  await select('测试电脑');
  await openManagement();
  await editComputer('desk');
  await saveDeskOffline(true);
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
  await toggle(false);
  await openManagement();
  assert.ok(await $(targetControl('desk')).isDisabled());
  assert.equal(await $(targetControl('desk')).getAttribute('aria-pressed'),'true');
  await editComputer('desk');
  await saveDeskOffline(false);
  await route(false);
  assert.equal(await $('#computer').getAttribute('aria-label'),'测试电脑');
  await toggle();
  assert.ok(await $(desk).isEnabled());
  await shot('restored');
  await toggle(false);
  await openManagement();
  await editComputer('desk');
  await saveDeskOffline(true);
  await select('local');
  await toggle();
  assert.match(await $(desk).getAttribute('aria-description'), /离线/);
  assert.ok(await $('#deviceList [data-device=laptop]').isEnabled());
  await shot('unavailable');
  await point(desk);
  await route(true);
  await page.keyboard.press('Escape');
  await route(false);
  await toggle(true,{key:'Enter'});
  await toggle(false);
  await openManagement();
  assert.ok(await $(targetControl('desk')).isDisabled());
  assert.equal(await $(targetControl('desk')).getAttribute('aria-pressed'),'false');
  await editComputer('desk');
  await saveDeskOffline(false);
  await route(false);
  await select('测试电脑');
  await select(laptop);
  await openManagement();
  await editComputer('desk');
  await saveDeskOffline(true);
  await route(false);
  await openManagement();
  await editComputer('desk');
  assert.ok(await $('#offline').isChecked());
  await saveDeskOffline(false);
  await route(false);

  result.step = 'pair code';
  await toggle();
  await point('#manageComputers svg');
  await managementList('list',initialIds);
  await activate('#findComputer');
  await scan('list',false);
  await shot('pair');
  await activate('#rescan');
  await scan('list',false);
  await $('#closeScan').focus();
  await page.keyboard.press('Shift+Tab');
  assert.ok(await $('#scanOverlay').evaluate(el => el.contains(document.activeElement)), 'Tab escaped scan overlay');
  await closeScan('list',initialIds);
  await activate('#manualComputer');
  await inlineForm('list');
  await configuredList(initialIds);
  await cancelForm('list',initialIds,'#manualComputer');
  await activate('#findComputer');
  await chooseCandidate('list',initialIds);
  await cancelForm('list',initialIds,'#findComputer');
  await activate('#findComputer');
  await chooseCandidate('list',initialIds);
  assert.match(await $('#codeHint').innerText(),new RegExp(code));
  await wrongCode('list',initialIds,'000000');
  await shot('wrong-code');

  result.step = 'pair retry';
  const newName = '书房电脑';
  assert.ok(!initial.includes(newName), 'expected an unpaired computer');
  const paired = [...initial,newName];
  const pairedIds = [...initialIds,'study'];
  await addComputer('list',initialIds);
  await shot('paired');
  await activate('#findComputer');
  await scan('list',true);
  await closeScan('list',pairedIds);
  await closeManagement('list');
  assert.deepEqual(await names(),paired);
  await toggle(false);
  result.step = 'new computer';
  drafts.set(newName,[]);
  await select(newName);
  await write(false);
  await toggle();
  assert.equal(await page.evaluate(() => document.activeElement.querySelector('b')?.textContent),newName);
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await route(true);
  await shot('keyboard');
  await page.keyboard.press('Enter');
  expectCurrent(laptop);
  await route(false);
  await focused(computer);
  for (const name of drafts.keys()) await select(name);
  result.segmentCounts = Object.fromEntries([...drafts].map(([name,d]) => [name,d.length]));

  result.step = 'explicit use';
  await openManagement();
  await managementList('list',pairedIds);
  await activate(targetControl('desk'));
  expectCurrent('测试电脑');
  await destination();
  assert.equal(await $(targetControl('desk')).getAttribute('aria-pressed'),'true');
  assert.equal(await $(targetControl('study')).getAttribute('aria-pressed'),'false');

  // Both launchers also work without an existing selection or a paired host.
  result.pairing = ['list-2'];
  for (const [entry,count] of [['settings',2],['list',0],['settings',0]]) {
    result.step = entry+'-'+count;
    await visit('&paired='+count);
    const fromList = entry==='list';
    const ids = initialIds.slice(0,count);
    if (fromList) {
      await toggle();
      await shot('empty');
      await point('#manageComputers svg');
      await managementList(entry,ids);
    } else {
      await point('#settings');
      await activate($('#tabs').getByRole('button',{name:'电脑连接'}));
      await managementList(entry,ids);
      if (!count) await shot('empty-settings');
    }
    await activate('#findComputer');
    await scan(entry,false);
    await closeScan(entry,ids);
    await activate('#findComputer');
    await chooseCandidate(entry,ids);
    await cancelForm(entry,ids,'#findComputer');
    await activate('#findComputer');
    await chooseCandidate(entry,ids);
    await wrongCode(entry,ids,'999999');
    await addComputer(entry,ids);
    if (!count && !fromList) await shot('first-pair');
    await activate('#findComputer');
    await scan(entry,true);
    await closeScan(entry,[...ids,'study']);
    await closeManagement(entry);
    if (!fromList) await openWithoutSwitching();
    assert.deepEqual(await names(),[...initial.slice(0,count),newName]);
    await activate('#deviceList [data-device=study]');
    expectCurrent(newName);
    drafts.set(current,[]);
    await route(false);
    if (!count) {
      await select('local');
      await toggle(false,{receiver:newName});
    }
    result.pairing.push(result.step);
  }

  result.safe = {};
  for (const side of ['right','left']) {
    result.step = 'safe '+side;
    await visit('&side='+side);
    const insets = () => $('#phone').evaluate(phone => {
      for (const [side,value] of Object.entries({t:18,b:12,l:8,r:4})) phone.style.setProperty('--safe-'+side,value+'px');
    });
    await insets();
    drafts.set('测试电脑',[]);
    const before = await header(page,side);
    await select('测试电脑');
    result.safe[side] = await header(page,side);
    assert.deepEqual(result.safe[side],before);
    await toggle();
    assert.ok(await $('#deviceList').evaluate(list => list.scrollHeight <= list.clientHeight),
      'both default devices must fit above the add button');
    await shot('safe-'+side);
    await toggle(false);
    await visit('&layout=split&sample=long&side='+side);
    await insets();
    const long = await draft();
    assert.equal(long.length,11);
    drafts.set('local',long);
    await $('#text').evaluate(el=>{el.scrollTop=el.scrollHeight;});
    const scroll = await $('#text').evaluate(el=>el.scrollTop);
    assert.ok(scroll>0);
    await openWithoutSwitching();
    await toggle(false);
    assert.equal(await $('#text').evaluate(el=>el.scrollTop),scroll);
    await select(laptop);
    await toggle();
    await shot('long-'+side);
    await expectIdle(clickBlank);
    await select('测试电脑');
    await select('local');
  }
  assert.equal(result.writes.length,8,'expected eight isolated writes per viewport');
}

async function run() {
  assert.ok(process.argv[2], 'node review-devices.cjs <out>');
  const out = resolve(process.argv[2]);
  mkdirSync(out, {recursive:true});
  const viewport = {width:390,height:844};
  const browser = await chromium.launch();
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,async () => {
    try { await browser.close(); } finally { process.exit(130); }
  });
  const result = {ok:false,version:browser.version()};
  const issues = [];
  try {
    const page = await browser.newPage({viewport,isMobile:true,hasTouch:true});
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => issues.push(String(e)));
    page.on('console', msg => { if (msg.type() === 'error') issues.push(msg.text()); });
    page.on('requestfailed', req => issues.push(req.failure()?.errorText+' '+req.url()));
    page.on('websocket', socket => issues.push(socket.url()));
    await page.route(/^https?:/, route => {
      issues.push(route.request().url());
      return route.abort();
    });
    await review(page,result,{shot:name => page.screenshot({path:join(out,name+'-390.png'), animations:'disabled'})});
    assert.deepEqual(issues,[], 'network or page error');
    result.ok = true;
    delete result.step;
  } catch (error) {
    result.error = error.message.slice(0,450);
    if (issues.length) result.issues = issues.slice(0,3);
    throw error;
  } finally {
    await browser.close();
    const report = {'chromium-390x844':result};
    writeFileSync(join(out,'devices.json'), JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report));
  }
}

module.exports = {review};
if (require.main === module) run().catch(e => { console.error(e); process.exitCode = 1; });
