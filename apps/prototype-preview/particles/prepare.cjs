'use strict';
// Assemble the offline media in a dedicated, clean test checkout. Never overwrite local changes.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '../../..');
const source = process.argv[2];
if (!source || process.argv.length !== 3) throw Error('Usage: node prepare.cjs <local-media-directory>');
const hashes = require('./media.json');
const media = new Map();
for (const [name, digest] of Object.entries(hashes)) {
  if (!/^[a-z0-9-]+\.(mp3|mp4|webp|wav)$/.test(name)) throw Error('Unexpected file name');
  const data = fs.readFileSync(path.join(source, name));
  if (createHash('sha256').update(data).digest('hex') !== digest) throw Error('Media mismatch: ' + name);
  media.set(name, data);
}
const preview = 'apps/prototype-preview/';
const quiet = preview + 'quiet-counter-skin/';
const cat = 'feedback/cat-voice/natural-rhythm-20261226/07-original.wav';
const wood = Buffer.from("const voiceWood='" + media.get('v1-wood.mp3').toString('base64') + "';\n");
const outputs = new Map([
  ['apps/siyin/fan.mp4', media.get('fan.mp4')],
  [quiet+'interactive/shared/wood.js', wood],
  [quiet+'motion-lab/assets/above.webp', media.get('above.webp')],
  ...['front.webp','light.webp','sculpture.webp','07-original.wav'].map(name=>[quiet+'interactive/art/'+name,media.get(name)]),
  ...[preview,preview+'cloudsea/','docs/voice-input-visual-design/'].map(dir=>[dir+cat,media.get('07-original.wav')])
]);
const writes = [];
for (const [relative, data] of outputs) {
  execFileSync('git', ['check-ignore','-q','--',relative], {cwd:root});
  const dest = path.join(root, relative);
  let dir = root;
  for (const part of relative.split('/')) {
    dir = path.join(dir,part);
    const st = fs.lstatSync(dir, {throwIfNoEntry:false});
    if (st?.isSymbolicLink()) throw Error('Use a clean checkout without local links: '+relative);
  }
  if (!fs.existsSync(dest)) writes.push([dest,data]);
  else if (!fs.readFileSync(dest).equals(data)) throw Error('Would overwrite an existing file: '+relative);
}
for (const [dest,data] of writes) {
  fs.mkdirSync(path.dirname(dest), {recursive:true,mode:0o700});
  fs.writeFileSync(dest,data,{flag:'wx',mode:0o600});
}
console.log('Verified',media.size,'inputs. Created',writes.length,'of',outputs.size,'local files.');
