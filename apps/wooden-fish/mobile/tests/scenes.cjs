'use strict';
// Observe pixels on the actual mobile page. The missing-image fixture simulates
// a decoder failure without altering the private source image or the build.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),{execFileSync}=require('node:child_process');
const pw=require(path.dirname(fs.realpathSync(execFileSync('which',['playwright'],{encoding:'utf8'}).trim())));
const probe=require('./probe.cjs'),manifest=require('../manifest.json');
const root=path.resolve(__dirname,'..'),file=path.join(root,'index.html'),proof=path.join(root,'proof');
fs.mkdirSync(proof,{recursive:true});
const report={sha256:require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex'),engines:{}};
async function test(engine){
  const browser=await pw[engine].launch({headless:true,...(engine==='chromium'?{args:['--mute-audio','--disable-background-networking']}:{} )});
  try{
    const p=await browser.newPage({isMobile:true,hasTouch:true,permissions:[],deviceScaleFactor:1,viewport:{width:568,height:320}});
    p.setDefaultTimeout(5500);
    const r=report.engines[engine]={version:browser.version(),scenes:[],flags:await probe(p)};
    await p.route(/^https?:/,route=>route.abort());
    await p.goto(pathToFileURL(file).href);await p.waitForSelector('[data-ready=true]');
    for(const skin of manifest.skins){
      await p.locator('#open').tap();
      await p.locator('input[value="'+skin.id+'"]').tap();
      await p.locator('#done').tap();
      const view=await p.evaluate(()=>{
        const layer=lighting,canvas=layer.canvas,g=canvas.getContext('2d');
        const plate=frames[prefs.scene],spec=catalog.get(prefs.scene);
        const shot=t=>{layer.seek(t);return g.getImageData(0,0,canvas.width,canvas.height).data};
        const a=shot(0),b=shot(500),c=shot(8000);
        let moved=0,seam=0,protectedAlpha=0;
        for(let i=0;i<a.length;i+=4){
          moved+=+(Math.abs(a[i+3]-b[i+3])>3);
          seam+=+(a[i]!==c[i]||a[i+1]!==c[i+1]||a[i+2]!==c[i+2]||a[i+3]!==c[i+3]);
        }
        if(spec.preserve){
          const [x,y,w,h]=spec.preserve;
          const crop=g.getImageData(x,y,w,h).data;
          for(let i=3;i<crop.length;i+=4)protectedAlpha=Math.max(protectedAlpha,crop[i]);
        }
        const stageBox=stage.getBoundingClientRect();
        const metal=['bowl','bell'].map(id=>{
          const {x,y,width,height}=$(id).getBoundingClientRect();
          return {id,x:x+width/2,y:y+height/2,width,height};
        });
        layer.resume();
        return {id:prefs.scene,base:key,photo:plate instanceof Image,instanceCount:$('atmos').childElementCount,
          moved,seam,protectedAlpha,metal,artWidth:stageBox.width,from:stats.sources.length,contacts:stats.contacts.length,total};
      });
      r.scenes.push(view);
      assert.equal(view.id,skin.id);assert.equal(view.base,skin.baseScene);
      assert.equal(view.photo,!!skin.preserve);
      assert.equal(view.instanceCount,1);
      assert.ok(view.moved>0,JSON.stringify(view));assert.equal(view.seam,0);assert.equal(view.protectedAlpha,0);
      assert.ok(view.artWidth>175);
      await p.waitForTimeout(530);
      assert.deepEqual(await p.evaluate(()=>[stats.sources.length,stats.contacts.length,total]),[view.from,view.contacts,view.total]);
      for(const target of view.metal){
        assert.ok(Math.min(target.width,target.height)>=43.98);
        await p.touchscreen.tap(target.x,target.y);await p.waitForTimeout(150);
      }
      await p.touchscreen.tap(34,144);await p.waitForTimeout(120);
      const actions=await p.evaluate(()=>[stats.sources.slice(-3).map(s=>s.sample),stats.contacts.slice(-3).map(c=>c.kind),total]);
      assert.deepEqual(actions,[['warm','bell','wood'],['bowl','bell','wood'],view.total+1]);
      view.actions=actions;
    }
    await p.addInitScript(()=>{
      const decode=HTMLImageElement.prototype.decode;
      HTMLImageElement.prototype.decode=function(){
        if(this.src===images['ai-stone'])return Promise.reject(Error('Missing image fixture'));
        return decode.call(this);
      };
    });
    await p.reload();await p.waitForSelector('[data-ready=true]');
    r.fallback=await p.evaluate(()=>({cards:[...document.querySelectorAll('[name=scene]')].map(el=>el.value),
      theme:prefs.scene,started:stats.sources.length,mic:stats.mic}));
    assert.deepEqual(r.fallback,{cards:['stone','light','front'],theme:'light',started:0,mic:0});
    assert.deepEqual(r.flags,{errors:[],net:[]});
  }finally{await browser.close()}
}
(async()=>{
  try{
    for(const engine of ['chromium','webkit'])await test(engine);
    report.pass=true;
  }finally{fs.writeFileSync(path.join(proof,'scenes.json'),JSON.stringify(report,null,2)+'\n')}
})().catch(e=>{console.error(e);process.exitCode=1});
