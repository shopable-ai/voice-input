'use strict';
// V1 has four colour swatches as stand-ins for the four existing art slots.
// No code, path, text, input map, permission or timing is accepted from a skin.
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {read}=require('./base.cjs');
const roles=['dawn','far','near','orb'];
function exact(v,keys){
  assert(v && Object.getPrototypeOf(v)===Object.prototype,'must be a JSON object');
  assert.deepEqual(Object.keys(v).sort(),[...keys].sort(),'unexpected or missing fields');
}
function validate(v){
  exact(v,['api','id','slots','motion','sound']);
  assert.equal(v.api,1);
  assert(typeof v.id==='string'&&/^[a-z][a-z0-9-]{0,31}$/.test(v.id),'invalid id');
  exact(v.slots,roles);
  for(const role of roles)assert(typeof v.slots[role]==='string'&&/^#[0-9a-fA-F]{6}$/.test(v.slots[role]),role);
  assert(['inherit','static'].includes(v.motion),'motion must obey host');
  assert.equal(v.sound,'inherit','sound policy belongs to host');
  Object.freeze(v.slots);
  return Object.freeze(v);
}
function load(file){
  assert(fs.lstatSync(file).isFile()&&fs.statSync(file).size<4096,'single small JSON only');
  assert.deepEqual(fs.readdirSync(path.dirname(file)),['skin.json'],'v1 accepts only skin.json');
  const v=validate(JSON.parse(read(file)));
  assert.equal(v.id,path.basename(path.resolve(path.dirname(file))),'id and directory must agree');
  return v;
}
function decorations(skin,run){
  const art={};
  for(const role of roles){
    const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'+
      (role==='orb'?'<circle cx="50" cy="50" r="41"':'<rect width="100" height="100"')+
      ' fill="'+skin.slots[role]+'"/></svg>';
    art[role]=Object.freeze({uri:'data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64')});
  }
  return Object.freeze({art:Object.freeze(art),run:!!run&&skin.motion==='inherit'});
}
module.exports={validate,load,decorations,roles,exact};
if(require.main===module){
  assert.equal(process.argv.length,3,'node scripts/skin.cjs examples/ink/skin.json');
  console.log('V1 OK',load(process.argv[2]).id);
}
