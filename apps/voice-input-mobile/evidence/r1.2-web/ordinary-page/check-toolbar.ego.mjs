// Run with repoRoot and spaceId set in the ego-browser Node script.
const { default: assert } = await import('node:assert/strict');
const { writeFile } = await import('node:fs/promises');
const task = await taskSpace(spaceId);
const tabs = await task.tabs();
const app = tabs.find(tab => tab.label && tab.url === 'http://127.0.0.1:8096/')?.page;
const prototype = tabs.find(tab => tab.label && tab.url === 'http://127.0.0.1:8128/voice-input.html')?.page;
assert.ok(app && prototype, 'Open and adopt the two acceptance pages first');

const evidence = repoRoot + '/apps/voice-input-mobile/evidence/r1.2-web/ordinary-page';
const toolbar = '[data-testid=app-toolbar]';
const button = label => '[aria-label="' + label + '"]';
const sizes = [[320, 568], [360, 640], [390, 844], [844, 390]];
const labels = ['编辑文稿', '复制全文', '全屏语音', '更多操作', '电脑连接'];
const results = [];

async function resize(page, width, height) {
  await page.cdp('Page.bringToFront');
  await page.cdp('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor:1, mobile:false});
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height]);
}

async function capture(page, name) {
  const { data } = await page.cdp('Page.captureScreenshot', {format:'png', captureBeyondViewport:false});
  await writeFile(evidence + '/' + name + '.png', Buffer.from(data, 'base64'));
}

async function menuFocus(page, label) {
  await page.waitForFunction(name => document.activeElement?.getAttribute('aria-label') === name, label, {timeout:3000});
}

await app.cdp('Page.bringToFront');
await app.reload({timeout:40000});
await app.waitForSelector(button('编辑文稿') + ':not([aria-disabled=true])', {timeout:15000});
assert.equal(await app.evaluate(() => typeof window.__voiceInputUiTest), 'undefined');
try {
  for (const [width, height] of sizes) {
    const size = width + 'x' + height;
    await resize(prototype, width, height);
    await prototype.waitForSelector('#splitter');
    await capture(prototype, 'ego-prototype-' + size);
    await resize(app, width, height);
    await app.waitForFunction(selector => [...document.querySelectorAll(selector+' img')].every(image => image.complete && image.naturalWidth>0), toolbar);
    const measured = await app.evaluate(selector => {
      const header = document.querySelector(selector);
      const boxOf = element => element.getBoundingClientRect();
      const hit = document.querySelector('[data-testid=draft-splitter]');
      return {
        headerHeight:boxOf(header).height,
        scrollHeight:document.documentElement.scrollHeight,
        split:[boxOf(document.querySelector('[data-testid=draft-splitter-line]')).height, boxOf(hit).height],
        buttons:[...header.querySelectorAll('[aria-label]')].map(node => {
          const { x, y, width, height } = boxOf(node);
          const corners = [[1, 1], [width-2, 1], [1, height-2], [width-2, height-2]];
          return {
            name:node.getAttribute('aria-label'), width, height,
            cursor:getComputedStyle(node).cursor,
            hit:corners.every(([dx, dy]) => node.contains(document.elementFromPoint(x+dx, y+dy))),
            image:!!node.querySelector('img')?.naturalWidth,
          };
        }),
      };
    }, toolbar);
    assert.deepEqual(measured.buttons, labels.map(name => ({name,width:44,height:44,cursor:'pointer',hit:true,image:true})), size);
    assert.equal(measured.headerHeight, 52);
    assert.equal(measured.scrollHeight, height);
    assert.deepEqual(measured.split, [12, 44]);
    await app.mouse.click(20, 26, {label:'复位顶栏截图焦点'});
    await capture(app, 'ego-app-' + size);

    await app.press(button('更多操作'), 'Enter');
    await menuFocus(app, '清空文稿');
    await app.keyboard.press('Tab');
    await menuFocus(app, '设置');
    await app.keyboard.press('Escape');
    await menuFocus(app, '更多操作');
    await app.click(button('更多操作'), {label:'打开更多操作菜单'});
    await menuFocus(app, '清空文稿');
    await app.mouse.click(20, 100, {label:'点菜单外的文稿区'});
    await menuFocus(app, '更多操作');
    results.push({size, ...measured, menu:'Enter, Tab, Escape, outside click and restored focus'});
  }
} finally {
  await prototype.cdp('Emulation.clearDeviceMetricsOverride');
  await app.cdp('Emulation.clearDeviceMetricsOverride');
  await app.cdp('Page.bringToFront');
}
await writeFile(evidence + '/toolbar.json', JSON.stringify(results, null, 2) + '\n');
console.log(results.map(({size,menu}) => ({size,menu})));
