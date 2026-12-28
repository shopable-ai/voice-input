'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {extendCatalog} = require('./catalog.cjs');
const pack = require('./themes.json');

const deck = Object.freeze({
  stone: Object.freeze({title: '静坐', bowl: [78,705,98], bell: [308,699,92]}),
  light: Object.freeze({title: '流光', bowl: [85,710,99], bell: [303,704,90]}),
  front: Object.freeze({title: '窗下'})
});
const art = {'ai-stone.png': Symbol('sculpture'), 'ai-light.png': Symbol('light')};

test('missing or partial local art retains all three original options', () => {
  for (const media of [{}, {'ai-stone.png': art['ai-stone.png']}, {'ai-light.png': art['ai-light.png']}]) {
    assert.deepEqual(extendCatalog(deck, media), deck);
  }
});

test('both local plates append two independent IDs without changing the original deck', () => {
  const result = extendCatalog(deck, art);
  assert.deepEqual(Object.keys(result), ['stone','light','front','ai-stone','ai-light']);
  assert.deepEqual(Object.keys(result), pack.order);
  for (const key of Object.keys(deck)) assert.equal(result[key], deck[key]);
  for (const {id, baseScene, image} of pack.themes) {
    assert.equal(result[id].id, id);
    assert.equal(result[id].caption, '许愿');
    assert.equal(result[id].plate, art[image]);
    assert.equal(result[id].baseScene, baseScene);
    assert.deepEqual(result[id].bowl, deck[baseScene].bowl);
    assert.deepEqual(result[id].bell, deck[baseScene].bell);
    assert.equal(result[id].staticUI, true);
    assert.equal(result[id].notice, pack.notice);
  }
});

test('artwork coordinates use the original upper register, never the footer', () => {
  assert.deepEqual(pack.viewport, [390, 844]);
  assert.deepEqual(pack.pixelSize, [780, 1688]);
  assert.deepEqual(pack.themes.map(t => t.titleCenter), [[195,403], [195,280]]);
  for (const t of pack.themes) {
    assert.deepEqual(t.labels, ['GPT','Claude','Gemini']);
    assert.equal(t.labelCenters.length, 3);
    assert(t.labelCenters.every(([x,y]) => x > 0 && x < 390 && y < t.titleCenter[1]));
    assert.equal(t.labelCenters[1][0], 195);
  }
});

test('a host-owned theme is never overwritten', () => {
  assert.throws(() => extendCatalog({...deck, 'ai-light': {}}, art), /Duplicate scene/);
});
