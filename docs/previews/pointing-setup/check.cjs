// Run with Node and Playwright. The walkthrough uses only public example numbers.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

async function verify() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 950 } });
    page.setDefaultTimeout(3500);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', req => { if (!req.url().startsWith('file:')) errors.push(req.url()); });
    await page.goto(pathToFileURL(path.join(__dirname, 'index.html')).href);
    const button = label => page.getByRole('button', { name: label, exact: true }).click();
    const speak = async text => {
      await page.fill('#sentence', text);
      await page.press('#sentence', 'Enter');
    };
    const check = async (id, value) => assert.ok((await page.innerText('#' + id)).includes(value), id + ' expected ' + value);
    const restart = () => button('重新开始');
    const choose = d => speak('把这个方向设为电脑 ' + d);
    const start = '语链，开始设置';
    const enable = '语链，启用指向选机';
    const calibrate = async names => {
      for (const d of names) {
        await choose(d);
        await button('模拟完成本台采样');
      }
    };
    const point = async () => {
      for (const d of 'BCA') await button('指向 ' + d);
      await check('title', '376');
    };
    const toSummary = async () => {
      await restart(); await speak(start); await calibrate('ABC'); await point();
    };
    async function capture(name) {
      assert.equal(await page.evaluate(() => document.body.scrollWidth > innerWidth), false);
      if (process.env.OUT) {
        await page.screenshot({ path: path.join(process.env.OUT, name + '.png'), fullPage: true });
      }
    }
    await capture('desktop');
    if (process.env.OUT) await page.pdf({path: path.join(process.env.OUT, 'F52.pdf'), preferCSSPageSize: true, printBackground: true});
    for (const text of ['开始设置','把这个方向设为电脑 A','他说'+start,'不要'+start,start+'吗',start+'，把这个方向设为电脑 A',start+'，不对',enable,enable+'三七六']) {
      await speak(text); await check('step','只听开始'); await check('status','校准 0/3');
    }
    await speak('语链开始设置。');
    for (const text of [start,'把这个方向设为电脑 A 和 B','把这个方向设为电脑 A，不对','把这个方向设为电脑 A，开会',enable]) {
      await speak(text); await check('step','等电脑');
    }
    await choose('A'); await button('只采一个点'); await speak('撤回上一次采样');
    await check('desks','0/15'); await speak('恢复上一步'); await check('desks','1/15');
    await speak('重新选电脑'); await check('step','等电脑'); await speak('恢复上一步');
    await check('desks','1/15'); await button('模拟完成本台采样'); await calibrate('BC');
    await button('指向 A'); await check('message','重校'); await check('status','校准 1/3');
    await speak(enable+'三七六'); await check('step','等电脑'); await calibrate('AB'); await point();
    await page.setViewportSize({width: 375, height: 812}); await capture('summary');
    await speak(enable); await check('title','037'); await check('status','未启用');
    await speak(enable+'，三七六'); await check('title','481');
    await speak(enable+'，四百八十一'); await check('step','手动确认');
    await button('取消'); await check('step','只听开始');
    await toSummary(); await speak(enable+'，三七六'); await check('step','已启用');
    await speak(start); await check('message','正文'); await check('step','已启用');
    await toSummary(); await speak('重校电脑 B'); await check('status','试指 0/3');
    await speak('取消设置'); await check('status','校准 0/3');
    await page.setViewportSize({width:320,height:640}); await toSummary();
    await speak(enable+'，三七'); await capture('retry'); await speak(enable+'零3七！');
    await check('step','已启用'); await check('status','正文写入 0');
    await toSummary(); await button('改用手动确认'); await check('status','未启用');
    await button('确认启用'); await check('step','已启用');
    assert.deepEqual(errors, []);
    console.log('PASS — Chromium ' + browser.version() + ', 1200 / 375 / 320 px, local walkthrough only');
  } finally {
    await browser.close();
  }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
