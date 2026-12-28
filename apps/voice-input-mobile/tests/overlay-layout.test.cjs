'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {readFileSync} = require('node:fs');
const {compileFunction} = require('node:vm');
const ts = require('typescript');

function load(path, imports = {}) {
  const filename = require.resolve(path);
  const code = ts.transpileModule(readFileSync(filename, 'utf8'), {
    fileName: filename, compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX},
  }).outputText;
  const result = {};
  compileFunction(code, ['exports', 'require'], {filename})(result, name => imports[name] ?? require(name));
  return result;
}
const layout = load('../src/overlayLayout.ts');
const discovery = load('../src/receiverDiscovery.ts');

test('saved rows retain identities and active or pending epochs even on one host', () => {
  const saved = [
    {deviceId: 'a', epoch: '1', name: '原电脑', address: '192.168.1.20:48448', status: 'offline'},
    {deviceId: 'b', epoch: '2', name: '后到异名', address: '192.168.1.20:48448', status: 'online'},
    {deviceId: 'c', epoch: '3', name: '后到异端口', address: '192.168.1.20:48449', status: 'online'},
    {deviceId: 'd', epoch: '4', name: '原电脑', address: '192.168.1.21:48448', status: 'online'},
  ].map(Object.freeze);
  Object.freeze(saved);
  const rows = discovery.visibleConfiguredComputers(saved);
  assert.deepEqual(rows, saved);
  assert.equal(rows[0], saved[0]);
  assert.equal(rows[3], saved[3]);
  assert.equal(saved.length, 4);
  const found = [
    {deviceId: 'e', name: '后到同址', host: '192.168.1.20', port: 48448},
    {deviceId: 'f', name: '后到同址异端口', host: '192.168.1.20', port: 48450},
    {deviceId: 'g', name: '原电脑', host: '192.168.1.22', port: 48448},
  ];
  assert.deepEqual(discovery.visibleReceiverCandidates(found, saved), [found[1], found[2]]);
  assert.deepEqual(discovery.visibleReceiverCandidates([...found, {...found[2], name: '后到名称'}]), found);
  const healthChanged = saved.map(row => ({...row, status: 'checking'}));
  assert.deepEqual(discovery.visibleConfiguredComputers(healthChanged).map(row => row.deviceId), ['a', 'b', 'c', 'd']);
  const moved = saved.map(row => row === saved[0] ? {...row, address: '192.168.1.23:48451'} : row);
  assert.deepEqual(discovery.visibleConfiguredComputers(moved).map(row => row.deviceId), ['a', 'b', 'c', 'd']);
  const pending = {...saved[0], epoch:''};
  assert.deepEqual(discovery.visibleConfiguredComputers([...saved,moved[0],pending]), [...saved,pending]);
});

test('the safe viewport and font size control tab scrolling, including IME resize', () => {
  for (const [width, height, scale, scroll] of [
    [393, 778, 1, false], [320, 568, 1, true], [393, 778, 2, true],
    [844, 390, 1, true], [393, 250, 1, true], [393, 778, 1, false],
  ]) assert.equal(layout.scrollDrawerNavigation(width, height, scale), scroll);
});

// Optional geometry test with the same Playwright installation as the Web UI suite.
// Render the real RN Web panel without starting Expo or accessing app storage.
let chromium;
try { ({chromium} = require('playwright')); } catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
}

test('320 px settings and connection sheet keep the icon, name and endpoint on one line',
  {skip: !chromium && 'needs Playwright'}, async t => {
    const {createElement: h, createRef} = require('react');
    const {renderToStaticMarkup} = require('react-dom/server');
    const rn = require('react-native-web');
    let fontScale = 1;
    const useWindowDimensions = () => ({height: 660, width: 320, fontScale});
    const mocks = {'react-native': {...rn, useWindowDimensions},
      'react-native-safe-area-context': {SafeAreaView: rn.View}, './overlayLayout': layout};
    const {OverlayPanel} = load('../src/AppOverlays.tsx', mocks);
    // These components are mounted with synthetic bindings and never call a receiver.
    const input = load('../src/InputDestination.tsx', {...mocks, './voiceFeedback': {}});
    const assets = ['computer-check', 'computer-x', 'computer', 'edit', 'refresh', 'trash'];
    const {ComputerSettings, ReceiverDiscoveryResults} = load('../src/ComputerSettings.tsx', {
      ...mocks, 'expo-network': {}, './receiverDiscovery': discovery, './InputDestination': input,
      './ComputerChoices': {computerTitle: d => d.name},
      ...Object.fromEntries(assets.map(name => ['../assets/toolbar/' + name + '.png', 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='])),
    });
    const browser = await chromium.launch({channel: process.env.VOICE_BROWSER_CHANNEL || 'chrome'});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 320, height: 660}});
    const name = '長い名前 Long computer 这是一台名字很长的电脑 '.repeat(3).trim();
    const a = {deviceId: 'saved-a', epoch: 'lane-a', address: '192.0.2.1:48448', name, status: 'offline', reason: '电脑面板无响应'};
    const b = {...a, deviceId: 'saved-b', epoch: 'lane-b', address: '192.0.2.1:48449', status: 'online', reason: undefined};
    const c = {...a, deviceId: 'saved-c', epoch: 'lane-c', address: '192.0.2.2:48448', status: 'online', reason: undefined};
    const targets = [a, b, c];
    const candidates = [{deviceId: 'new-d', name: '不应出现的发现', host: '192.0.2.1', port: 48449},
      {deviceId: 'new-e', name, host: '192.0.2.3', port: 48448},
      {deviceId: 'new-f', name, host: '192.0.2.3', port: 48449},
      {deviceId:'new-g', name, host:'fe80:1234:5678:9012:3456:7890:abcd:1234%en0', port:58449}];
    const noop = () => {};
    const identity = key => key;
    for (const presentation of ['drawer', 'sheet']) for (fontScale of [1, 2]) {
      const controls = h(ComputerSettings, {t: identity, native: {targets, target: a, pairing: null},
        destination: {onSelect: noop, recognition: '', permission: true, sounds: false, local: false, paired: false, mode: 'panel', disabled: false},
        choices: {devices: targets.map(row => ({...row, key: row.deviceId, lane: {targetDeviceId: row.deviceId, pairingEpoch: row.epoch}})),
          selected: a.deviceId, disabled: false, onSelect: noop}, findButton: createRef(), onFind: noop});
      const found = h(ReceiverDiscoveryResults, {t: identity, discovery: {status: 'found', candidates}, targets, onRescan: noop, onSelect: noop});
      const html = renderToStaticMarkup(h(OverlayPanel, {presentation, language: 'zh-Hans', title: '电脑连接',
        closeLabel: '关闭', closeRef: createRef(), contentRef: createRef(), onClose: noop}, controls, found));
      const large = fontScale === 2 ? '[data-testid=computer-row-name]{font-size:30px !important;line-height:42px !important}' +
        '[data-testid=computer-row-address]{font-size:22px !important;line-height:32px !important}' : '';
      await page.setContent('<!doctype html><style>' + rn.StyleSheet.getSheet().textContent + large + '</style>' + html);
      const rows = page.locator('[data-testid=configured-computer],[data-testid=discovered-computer]');
      const addresses = [a.address, b.address, c.address, ...candidates.slice(1).map(discovery.candidateAddress)];
      assert.deepEqual(await rows.allTextContents(), addresses.map(address => name + address));
      assert.deepEqual(await rows.getByTestId('computer-row-name').allTextContents(), addresses.map(() => name));
      assert.deepEqual(await rows.getByTestId('computer-row-address').allTextContents(), addresses);
      assert.equal(await page.getByTestId('computer-selected-marker').count(), 0);
      for (const row of await rows.all()) {
        const geometry = await row.getByTestId('computer-row-name').evaluate(el => {
          const box = el.getBoundingClientRect(), css = getComputedStyle(el);
          const row = el.closest('[data-testid=configured-computer],[data-testid=discovered-computer]');
          const address = row.querySelector('[data-testid=computer-row-address]');
          const endpoint = address.getBoundingClientRect();
          const text = document.createTreeWalker(address, NodeFilter.SHOW_TEXT).nextNode();
          const range = document.createRange();
          range.setStart(text, text.data.lastIndexOf(':'));
          range.setEnd(text, text.length);
          const port = range.getBoundingClientRect();
          return {line: box.height, lineHeight: parseFloat(css.lineHeight), row: row.getBoundingClientRect().height,
            width: box.width, overflow: el.scrollWidth > el.clientWidth,
            addressLine: endpoint.height, addressLineHeight: parseFloat(getComputedStyle(address).lineHeight),
            portVisible: port.left >= endpoint.left - 1 && port.right <= endpoint.right + 1 && port.width > 25,
            inlineAddress: endpoint.width > 35 && endpoint.left >= box.right && endpoint.top < box.bottom && endpoint.bottom > box.top};
        });
        assert.equal(geometry.line, geometry.lineHeight);
        assert.equal(geometry.addressLine, geometry.addressLineHeight);
        assert.equal(geometry.inlineAddress, true, JSON.stringify(geometry));
        assert.equal(geometry.portVisible, true, JSON.stringify(geometry));
        assert.ok(geometry.row >= 44 && geometry.row <= (fontScale === 1 ? 50 : 56), JSON.stringify(geometry));
        assert.ok(geometry.width >= 32 && geometry.overflow, JSON.stringify(geometry));
      }
      assert.equal(await page.getByRole('radio', {name: name + ' · ' + a.address + ' · 离线 · 请检查电脑连接。', exact: true}).getAttribute('aria-checked'), 'true');
      assert.equal(await page.getByRole('radio', {name: /面板|光标|写入位置/}).count(), 0);
      assert.equal(await page.getByRole('radio', {name: name + ' · ' + c.address + ' · 在线'}).getAttribute('aria-checked'), 'false');
      assert.equal(await page.getByRole('button', {name: '选择, ' + name + ', 192.0.2.3:48448'}).count(), 1);
      assert.equal(await page.getByTestId('computer-counts').textContent(), '已配对 3 台 · 在线 2 台');
      assert.equal(await page.getByText('找到 3 台电脑', {exact: true}).count(), 1);
    }
  });
test('short and long forms share the full safe frame, bounded tail and fixed heading',
  {skip: !chromium && 'needs Playwright'}, async t => {
    const {createElement: h, createRef} = require('react');
    const {renderToStaticMarkup} = require('react-dom/server');
    const rn = require('react-native-web');
    const {OverlayPanel} = load('../src/AppOverlays.tsx', {
      'react-native': {...rn, useWindowDimensions: () => ({height: 778, width: 393, fontScale: 1})},
      'react-native-safe-area-context': {SafeAreaView: rn.View}, './overlayLayout': layout,
    });
    const browser = await chromium.launch({channel: process.env.VOICE_BROWSER_CHANNEL || 'chrome'});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 393, height: 778}});
    async function measure(contentHeight, presentation = 'drawer') {
      const html = renderToStaticMarkup(h(OverlayPanel, {presentation, language: 'zh-Hans', title: '设置',
        closeLabel: '关闭', closeRef: createRef(), contentRef: createRef(), onClose() {},
        navigation: presentation === 'drawer' && h(rn.View, {style: {height: 125}}),
      }, h(rn.View, {testID: 'last', style: {height: contentHeight}})));
      await page.setContent('<!doctype html><style>' + rn.StyleSheet.getSheet().textContent +
        'body{display:flex;flex-direction:column;justify-content:flex-end;height:100vh;margin:0}</style>' + html);
      return page.evaluate(() => {
        const find = id => document.querySelector('[data-testid="' + id + '"]');
        const frame = find('settings-drawer');
        const scroll = find('sheet-content');
        const box = el => el.getBoundingClientRect();
        const top = box(find('overlay-panel-header')).top;
        scroll.scrollTop = scroll.scrollHeight;
        const surface = box(find('settings-drawer-surface') || find('floating-sheet'));
        return {height: surface.height, bottom: surface.bottom, tail: surface.bottom - box(find('last')).bottom,
          offset: scroll.scrollTop, headerShift: box(find('overlay-panel-header')).top - top,
          frame: frame && box(frame).height};
      });
    }
    for (const content of [269, 518, 1200, 269]) {
      const m = await measure(content);
      assert.equal(m.frame, 778);
      assert.equal(m.tail, 13);
      assert.equal(m.headerShift, 0);
      assert.equal(m.offset > 0, content > 778);
      if (m.offset) assert.equal(m.bottom, 778);
      t.diagnostic(JSON.stringify(m));
    }
    const sheet = await measure(200, 'sheet');
    assert.equal(sheet.frame, null);
    assert.equal(sheet.bottom, 778);
    assert.equal(sheet.tail, 12);
  });
