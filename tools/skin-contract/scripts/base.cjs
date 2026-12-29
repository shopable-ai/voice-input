'use strict';
// Only read the pinned Git objects. No checkout, npm install, adb or Gradle.
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const {execFileSync}=require('node:child_process'), assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const repo=path.resolve(process.env.VOICE_REPO || path.resolve(root,'../..'));
const mobile='apps/voice-input-mobile', core='packages/voice-input-core';
const rev='ef17ebafbb81bc22a2f41c30cc5cc18f6a3d9781';
const tag='v0.1.20-cloudsea.10', branch='qa/cloudsea-0.1.20-10';
const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const read=p=>fs.readFileSync(p,'utf8');
const git=(...args)=>execFileSync('git',['--no-optional-locks','--no-replace-objects','-C',repo,...args],{maxBuffer:16*1024*1024});
const obj=s=>git('rev-parse','--verify',s).toString().trim();
function refs(){
  assert.equal(obj('refs/tags/'+tag+'^{commit}'),rev,'QA tag mismatch');
  assert.equal(obj('refs/heads/'+branch),rev,'QA branch mismatch');
  const trees={mobile:obj(rev+':'+mobile),core:obj(rev+':'+core)};
  assert.equal(trees.mobile,'b5b58daec4ad1b0d1bf3a7f99b1df94943966ec2');
  assert.equal(trees.core,'7dd4dd5fcacd9d3c45d28888dc252074c77071ad');
  return {rev,tag,branch,trees};
}
const suites=['gesture','segment','structured-sqlite','cloudsea-contract','cloudsea-labels',
 'focused-voice-overlap','gesture-haptics','overlay-layout','receiver-connection-feedback',
 'receiver-dispatch','direct-voice','sf04-capture-feedback','streaming-asr','xfyun-direct','cloud-memo','android-recovery/controller'];
const suiteFile=name=>'tests/'+name+(name==='android-recovery/controller'?'.cjs':'.test.cjs');
const paths=[mobile+'/src',core,mobile+'/index.ts',mobile+'/package.json',mobile+'/tests/android-recovery/phone.cjs',...suites.map(name=>mobile+'/'+suiteFile(name))];
function walk(dir,prefix=''){
  return fs.readdirSync(path.join(dir,prefix),{withFileTypes:true}).flatMap(e=>{
    const file=path.join(prefix,e.name);
    assert(!e.isSymbolicLink(),file);
    return e.isDirectory()?walk(dir,file):[file];
  }).sort();
}
function digest(dir){
  const paths=walk(dir).filter(p=>p.startsWith(core+'/')||p.startsWith(mobile+'/src/')||p===mobile+'/index.ts');
  return {count:paths.length,sha256:sha(JSON.stringify(paths.map(p=>[p,sha(fs.readFileSync(path.join(dir,p)))])))};
}
async function snapshot(callback){
  const info=refs();
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'voice-skin-ef17-'));
  try{
    const tar=git('archive','--format=tar',rev,'--',...paths);
    execFileSync('tar',['-x','-C',dir],{input:tar});
    const files=walk(dir);
    // Check files byte for byte against Git blobs, including tests.
    const tree=git('ls-tree','-rz',rev,'--',...paths).toString().split('\0').filter(Boolean);
    assert.equal(files.length,tree.length);
    for(const row of tree){
      const [,id,file]=row.match(/^100[0-7]{3} blob ([a-f0-9]+)\t(.+)$/);
      const buf=fs.readFileSync(path.join(dir,file));
      const oid=require('node:crypto').createHash('sha1').update('blob '+buf.length+'\0').update(buf).digest('hex');
      assert.equal(oid,id,file);
    }
    const cwd=path.join(dir,mobile), deps=path.join(repo,mobile,'node_modules');
    const env={PATH:process.env.PATH,NODE_PATH:deps,TMPDIR:dir,LANG:'en_US.UTF-8'};
    const before=digest(dir);
    const result=await callback({dir,cwd,env,deps,info,before,files});
    assert.deepEqual(digest(dir),before,'app or core changed');
    return {...info,node:process.version,extracted:files.length,source:before,sourceAfter:digest(dir),...result};
  }finally{fs.rmSync(dir,{recursive:true,force:true});} // own disposable snapshot only
}
module.exports={repo,root,rev,tag,branch,mobile,core,read,sha,git,obj,refs,suites,suiteFile,snapshot,digest};
