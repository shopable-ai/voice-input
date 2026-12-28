'use strict';
// One offline page. Media is read from the user's originals, never checked in.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const manifest=require('./manifest.json');
const pack=require('../theme-packs/ai-wish/themes.json');
const {extendCatalog}=require('../theme-packs/ai-wish/catalog.cjs');
const root=path.dirname(__dirname),r2=path.resolve(process.argv[2]||root);
const wish=process.argv[3]&&path.resolve(process.argv[3]);
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
function load(dir,{file,sha256}){
  const bytes=fs.readFileSync(path.join(dir,file));
  if(sha(bytes)!==sha256)throw Error('Unexpected media: '+file);
  return bytes.toString('base64');
}
const image=(dir,asset)=>'data:image/'+(asset.file.endsWith('.webp')?'webp':'png')+';base64,'+load(dir,asset);
const images={},samples={},approved={};
for(const [key,item] of Object.entries(manifest.r2))images[key]=image(r2,item);
for(const [key,item] of Object.entries(manifest.sounds))samples[key]=load(r2,item);
if(wish){
  for(const item of Object.values(manifest.optional)){
    try{approved[item.file]=image(wish,item)}
    catch(e){console.warn('Omitting optional pack:',e.code||e.message);break}
  }
}
const base=Object.fromEntries(manifest.skins.filter(s=>s.id===s.baseScene).map(s=>[s.id,s]));
const catalog=extendCatalog(base,approved);
const skins=manifest.skins.filter(s=>Object.hasOwn(catalog,s.id));
for(const skin of skins){
  const item=catalog[skin.id];
  if(item.baseScene!==skin.baseScene)throw Error('Incorrect geometry: '+skin.id);
  if(item.staticUI)images[skin.id]=item.plate;
}
const media='const {samples,images,skins,artNotice}='+JSON.stringify({samples,images,skins,artNotice:pack.notice})+';\n';
const day='const dayFX=(()=>{'+read('render/geometry.js')+read('render/motion.js')+';return {scenes,contact,settle,buildWood,note:emitNote}})();';
const night='const nightFX=(()=>{'+read('render/wish.js')+';return {scenes,contact,settle,buildWood,note}})();';
const js=[day,night,read('render/art.js'),read('../ambient/ambient.js'),read('hold.js'),read('app.js')].join('\n');
new Function(js);
const html=read('page.html').replace('<!--STYLE-->',()=>'<style>'+read('style.css')+'</style>')
  .replace('<!--SCRIPTS-->',()=>'<script>\n'+media+js+'\n</script>');
const out=path.join(__dirname,'index.html');
fs.writeFileSync(out+'.tmp',html,{mode:0o600});
fs.renameSync(out+'.tmp',out);
console.log(JSON.stringify({file:path.basename(out),sha256:sha(html),bytes:Buffer.byteLength(html),skins:skins.map(s=>s.id)}));
