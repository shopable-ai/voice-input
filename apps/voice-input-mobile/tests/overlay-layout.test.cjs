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
