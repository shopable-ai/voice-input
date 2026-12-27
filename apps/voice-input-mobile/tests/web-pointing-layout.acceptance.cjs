// Run from the mobile app with Playwright available on NODE_PATH.
const assert = require('node:assert/strict');
const {mkdir, writeFile} = require('node:fs/promises');
const {join} = require('node:path');
const {test} = require('node:test');
const {buildPointingApp, openPointingApp} = require('./fixtures/web-pointing-entry.cjs');

const button = (scope, name) => scope.getByRole('button', {name, exact: true});
const evidence = process.env.POINTING_LAYOUT_EVIDENCE;
const baseline = process.env.POINTING_LAYOUT_BASELINE;
const dimensions = [
  {width: 390, height: 844, scale: 1},
  {width: 320, height: 568, scale: 2},
];

function readLayout(root) {
  const scroller = root.querySelector('[data-testid="sheet-content"]');
  const surface = root.querySelector('[data-testid="settings-drawer-surface"]') ?? root;
  const header = root.querySelector('[data-testid="overlay-panel-header"]');
  const choices = root.querySelector('[data-testid="computer-choices"]');
  const rows = [...root.querySelectorAll('[data-testid="configured-computer"]')];
  const pointing = root.querySelector('[data-testid="pointing-setup"]');
  const list = root.querySelector('[data-testid="input-destination"]');
  const toggle = pointing?.children[0];
  const detail = pointing?.children[1];
  const rect = element => element?.getBoundingClientRect();
  const close = header.querySelector('[role="button"]');
  const last = scroller.firstElementChild.lastElementChild;
  const extent = rect(scroller);
  const overflow = [];
  for (const element of [list, pointing, ...pointing?.querySelectorAll('*') ?? []].filter(Boolean)) {
    const b = rect(element);
    if (b.width && (b.left < extent.left - 1 || b.right > extent.right + 1)) overflow.push(element.textContent);
  }
  const labels = [...toggle?.children ?? []].map(label => {
    const range = document.createRange();
    range.selectNodeContents(label);
    const box = rect(label);
    return {
      box,
      size: parseFloat(getComputedStyle(label).fontSize),
      clipped: [...range.getClientRects()].some(line => line.left < box.left - 1 || line.right > box.right + 1 ||
        line.top < box.top - 1 || line.bottom > box.bottom + 1),
    };
  });
  const rowLayout = rows.map(row => {
    const choice = row.querySelector('[data-testid="destination-computer"]');
    const icon = row.querySelector('[data-testid="configured-computer-icon"]');
    const name = row.querySelector('[data-testid="computer-row-name"]');
    const address = row.querySelector('[data-testid="computer-row-address"]');
    return {choice: rect(choice), icon: rect(icon), name: rect(name), address: rect(address),
      edit: rect(row.querySelector('[role="button"]')), label: choice?.getAttribute('aria-label')};
  });
  const frame = rect(root);
  const hit = (x, y) => document.elementFromPoint(x, y);
  return {
    frame, surface: rect(surface), scroll: extent, close: rect(close), last: rect(last), list: rect(list),
    choices: rect(choices), toggle: rect(toggle), labels, overflow, rowLayout,
    lastRow: rect(rows.at(-1)), firstDetail: rect(detail?.firstElementChild),
    scrollTop: scroller.scrollTop, maxScroll: scroller.scrollHeight - scroller.clientHeight,
    scrollLeft: scroller.scrollLeft, horizontalOverflow: scroller.scrollWidth - scroller.clientWidth,
    pageY: window.scrollY, viewport: {width: innerWidth, height: innerHeight},
    leftBottomInPanel: root.contains(hit(frame.left + 3, frame.bottom - 3)),
    rightBottomBackdrop: !!hit(frame.right + 3, frame.bottom - 3)?.closest('[data-testid="sheet-backdrop"]'),
  };
}

function assertLayout(geometry, entry, count, scale, expanded) {
  const {frame, surface, viewport, toggle, labels, scroll, rowLayout, choices, lastRow, list, close, last} = geometry;
  assert.deepEqual(geometry.overflow, []);
  assert.equal(geometry.horizontalOverflow, 0);
  assert.equal(geometry.scrollLeft, 0);
  assert.equal(geometry.pageY, 0);
  assert.ok(close.width >= 44 && close.height >= 44);
  assert.ok(Math.abs(frame.bottom - viewport.height) <= 1, JSON.stringify(frame));
  if (entry === 'settings') {
    assert.ok(Math.abs(frame.top) <= 1 && Math.abs(frame.left) <= 1);
    assert.ok(geometry.leftBottomInPanel && geometry.rightBottomBackdrop);
  }
  if (geometry.maxScroll === 0 || geometry.maxScroll - geometry.scrollTop <= 1) {
    const gap = (entry === 'settings' ? surface : frame).bottom - last.bottom;
    assert.ok(gap >= 11 && gap <= 14, 'last item gap: ' + gap);
  }
  assert.equal(rowLayout.length, count);
  for (const row of rowLayout) {
    assert.ok(row.choice?.height >= 44 && row.choice.width >= 44 && row.edit.height >= 44 && row.edit.width >= 44);
    assert.ok(row.icon.right <= row.name.left && row.name.right <= row.address.left + 1);
    assert.ok(row.name.top < row.address.bottom && row.address.top < row.name.bottom);
    assert.match(row.label, /电脑 [AB] · 192\.0\.2\.\d+:8088 · 在线/);
  }
  if (count < 2) return;
  assert.ok(toggle.width >= 44 && toggle.height >= 44);
  assert.equal(labels[0].size, 14 * scale);
  assert.equal(labels[1].size, 13 * scale);
  for (const {box, clipped} of labels) {
    assert.ok(!clipped && box.top >= toggle.top && box.bottom <= toggle.bottom && box.left >= toggle.left && box.right <= toggle.right);
  }
  const [title, status] = labels.map(label => label.box);
  assert.ok(title.right <= status.left || title.bottom <= status.top, 'header labels overlap');
  if (entry === 'more') {
    assert.ok(Math.abs(toggle.top - lastRow.bottom - 8) <= 1);
    assert.ok(Math.abs(toggle.left - lastRow.left) <= 1 && Math.abs(toggle.right - lastRow.right) <= 1);
  } else {
    assert.ok(choices.top >= list.bottom && Math.abs(toggle.top - choices.bottom - 8) <= 1);
    assert.ok(Math.abs(toggle.left - scroll.left) <= 1 && Math.abs(toggle.right - scroll.right) <= 1);
  }
  if (expanded) assert.ok(Math.abs(geometry.firstDetail.top - toggle.bottom - 8) <= 1);
}


// Double the renderer's pixel-based text and line-height rules. Keep the
// viewport and touch targets fixed. Android system font scaling is separate.
async function scaleText(page, scale) {
  await page.evaluate(scale => {
    for (const sheet of document.styleSheets) for (const rule of sheet.cssRules) {
      for (const property of ['font-size', 'line-height']) {
        const value = rule.style?.getPropertyValue(property);
        if (/^\d+(?:\.\d+)?px$/.test(value ?? '')) rule.style.setProperty(property, parseFloat(value) * scale + 'px');
      }
    }
  }, scale);
}

async function exercise(t, app, browser, isBaseline) {
  const label = isBaseline ? 'before' : 'after';
  const shots = [];
  for (const {width, height, scale} of dimensions) for (const paired of isBaseline ? [['B', 'A']] : [[], ['A'], ['B', 'A']]) {
    const scenario = await openPointingApp(browser, app, {paired, viewport:{width, height}});
    const {page} = scenario;
    try {
      if (scale > 1) await scaleText(page, scale);
      // Lookups and settings navigation must not start either capture path.
      const before = await scenario.audit();
      for (const entry of ['more', 'settings']) {
        const opener = entry === 'more' ? '更多操作' : '打开设置';
        const openerButton = button(page.getByTestId('app-toolbar'), opener);
        await openerButton.click();
        const navigation = entry === 'more' ? page.getByRole('dialog', {name:'更多操作', exact:true}) : page.getByTestId('settings-navigation');
        await button(navigation, '电脑连接').click();
        const panel = page.getByTestId(entry === 'more' ? 'floating-sheet' : 'settings-drawer');
        const count = paired.length;
        await panel.getByText('已配对 ' + count + ' 台 · 在线 ' + count + ' 台', {exact:true}).waitFor();
        await button(panel, '查找电脑').waitFor();
        await button(panel, '手动添加').waitFor();
        assert.equal(await panel.getByTestId('destination-local').count(), 1);
        const choiceBlock = panel.getByTestId('computer-choices');
        const success = button(panel, '写入成功提示');
        const showCues = count > 0 && (entry === 'settings' || isBaseline);
        const toggle = button(panel, '指向选机');
        assert.equal(await choiceBlock.count(), Number(showCues));
        assert.equal(await success.count(), Number(showCues));
        assert.equal(await panel.getByRole('radiogroup').count(), 1);
        if (!showCues) assert.equal(await panel.getByText(/写入成功提示|电脑提示需接收器支持/).count(), 0);
        assert.equal(await toggle.count(), Number(count >= 2));
        const capture = async (state, expanded = false) => {
          const name = [entry, width, scale * 100, count, state].join('-');
          const geometry = await panel.evaluate(readLayout);
          if (!isBaseline) assertLayout(geometry, entry, count, scale, expanded);
          const file = name + '.png';
          if (evidence) await page.screenshot({path:join(evidence, label, file), animations:'disabled'});
          shots.push({entry, width, height, scale, count, state, file, geometry});
        };
        const scroller = panel.getByTestId('sheet-content');
        const scrollEnd = () => scroller.evaluate(node => {node.scrollTop = node.scrollHeight;});
        if ((await panel.evaluate(readLayout)).maxScroll > 0) await capture('collapsed-start');
        if (count >= 2) {
          assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
        }
        await scrollEnd();
        await capture('collapsed');
        if (count >= 2) {
          // Focus and activate the same full-width header with the keyboard.
          await toggle.focus();
          assert.ok(await toggle.evaluate(node => node === document.activeElement));
          await toggle.press('Enter');
          assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
          await button(panel, '校准方向').waitFor();
          await toggle.scrollIntoViewIfNeeded();
          await scroller.evaluate(node => {
            const header = node.querySelector('[data-testid="pointing-setup"] > [role="button"]');
            const scroll = node.getBoundingClientRect();
            const box = header.getBoundingClientRect();
            if (scroll.bottom - box.bottom < 150) node.scrollTop += Math.max(0, box.top - scroll.top);
          });
          await capture('expanded', true);
          const header = panel.getByTestId('overlay-panel-header');
          const headerY = (await header.boundingBox()).y;
          await scrollEnd();
          const enable = button(panel, '确认启用');
          assert.ok(await enable.isVisible());
          const end = await panel.evaluate(readLayout);
          assert.ok(end.last.bottom <= end.scroll.bottom + 1);
          assert.equal((await header.boundingBox()).y, headerY);
          if (end.maxScroll > 0) {
            assert.ok(Math.abs(end.scrollTop - end.maxScroll) <= 1);
            await capture('expanded-end', true);
          }
          await toggle.click();
          assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
        }
        if (showCues) {
          await success.click();
          assert.equal(await choiceBlock.getByRole('radiogroup').count(), count);
          assert.equal(await choiceBlock.getByRole('radio', {checked:true}).count(), count);
        }
        await button(panel, '关闭').click();
        await panel.waitFor({state:'detached'});
        assert.ok(await openerButton.evaluate(node => node === document.activeElement));
      }
      const after = await scenario.audit();
      assert.equal(after.microphone, before.microphone);
      assert.deepEqual(after.command, before.command);
      assert.deepEqual(after.directions, before.directions);
      assert.deepEqual(after.writes, before.writes);
      assert.ok(after.bridge.every(event => event.action === 'check'));
      assert.deepEqual(scenario.errors, []);
      assert.deepEqual(scenario.blocked, []);
    } catch (error) {
      t.diagnostic(JSON.stringify({paired, width, scale, audit:await scenario.audit(), errors:scenario.errors,
        overlay:await page.getByRole('dialog').allTextContents()}));
      throw error;
    } finally { await scenario.close(); }
  }
  const metrics = {browser:browser.version(), overlays:app.overlayHashes, files:app.files, shots};
  if (evidence) await writeFile(join(evidence, label, 'geometry.json'), JSON.stringify(metrics, null, 2) + '\n');
  t.diagnostic(label + ' ' + shots.length + ' layout states with zero capture or receiver side effects');
}

test('PC06 computer-connection entries preserve controls and fit collapsed and expanded layouts',
  {timeout:360_000}, async t => {
    const builds = baseline ? [true, false] : [false];
    for (const isBaseline of builds) {
      const label = isBaseline ? 'before' : 'after';
      if (evidence) {
        await mkdir(evidence, {recursive:true});
        await mkdir(join(evidence, label));
      }
      const app = await buildPointingApp({sourceOverlay:isBaseline ? JSON.parse(baseline) : {}, signal:t.signal});
      try {
        const browser = await app.launch();
        try { await exercise(t, app, browser, isBaseline); }
        finally { await browser.close(); }
      } finally { await app.close(); }
    }
  });
