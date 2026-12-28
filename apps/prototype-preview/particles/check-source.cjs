'use strict';
// No media, microphone, phone or browser required.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {Script} = require('node:vm');
const {execFileSync} = require('node:child_process');
const app = path.resolve(__dirname,'..');
const root = path.resolve(app,'../..');
const old = path.join(root,'docs/voice-input-visual-design');
const targets = ['cloudsea/preview.html','fan-breeze-v1/preview.html','quiet-counter-skin/interactive/index.html'];
const layers = ['themes.js','particles.js','bridge.js','contact.js','host.js'];
const read = file => fs.readFileSync(file,'utf8');
for (const target of targets) test(target+' loads the same five scripts in order',()=>{
  const html = path.join(app,target);
  const files = [...read(html).matchAll(/<script[^>]+src="([^"]+)"/g)].map(match=>match[1]);
  assert.deepEqual(files.filter(f=>f.includes('particles/')).map(f=>fs.realpathSync(path.resolve(path.dirname(html),f))),layers.map(f=>path.join(__dirname,f)));
  for (const name of files) {
    if(name==='shared/wood.js') continue; // private, generated sample
    const file = path.resolve(path.dirname(html),name);
    assert.ok(fs.realpathSync(file).startsWith(root+path.sep));
    new Script(read(file),{filename:name});
  }
  const alias = path.join(old,target.replace(/^cloudsea\//,''));
  assert.equal(fs.realpathSync(html),fs.realpathSync(alias));
});
test('legacy layout and art aliases point to the canonical files',()=>{
  for (const name of ['preview.html','preview.css','cloud.css','preview-cloudsea-qa6.js','interaction-waterglass-v3.js','piano.js','particles']) {
    assert.equal(fs.realpathSync(path.join(old,name)), fs.realpathSync(path.join(app,'cloudsea',name)));
  }
  for (const asset of ['art/aurora.png','art/mist-12.png','art/mist-19.png','art/petal.png','art/rose.png','cloudsea/dawn.png','cloudsea/orb.svg']) {
    assert.equal(fs.realpathSync(path.join(app,'cloudsea',asset)),fs.realpathSync(path.join(app,asset)));
  }
});
test('private inputs and generated audio stay outside the index',()=>{
  const hashes = require('./media.json');
  const fish = require('../../wooden-fish/mobile/manifest.json');
  assert.equal(hashes['v1-wood.mp3'],fish.sounds.wood.sha256);
  assert.equal(hashes['front.webp'],fish.r2.front.sha256);
  assert.equal(Object.keys(hashes).length,7);
  for(const h of Object.values(hashes))assert.match(h,/^[0-9a-f]{64}$/);
  const tracked = execFileSync('git',['ls-files','--','apps/siyin/fan.mp4','apps/prototype-preview/quiet-counter-skin/interactive/art','apps/prototype-preview/quiet-counter-skin/motion-lab/assets','apps/prototype-preview/quiet-counter-skin/interactive/shared/wood.js','**/07-original.wav'],{cwd:root,encoding:'utf8'});
  assert.equal(tracked,'');
});
