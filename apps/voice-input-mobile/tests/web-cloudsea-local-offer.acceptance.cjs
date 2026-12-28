// Force only the Android availability gate in a separate Web export. No permission request.
const {buildPointingApp,openPointingApp}=require('./fixtures/web-pointing-entry.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const out=path.resolve(process.env.CLOUD_PROOF||fs.mkdtempSync(path.join(require('node:os').tmpdir(),'cloud-offer-')));
fs.mkdirSync(out,{recursive:true});
const overlay=path.join(out,'offer.tsx'),gate="const offlineMode=doc&&!controlled&&Platform.OS==='android'";
const src=fs.readFileSync(path.join(__dirname,'../src/App.tsx'),'utf8');
assert.ok(src.includes(gate));
fs.writeFileSync(overlay,src.replace(gate,"const offlineMode=doc&&!controlled"));
(async()=>{
 const app=await buildPointingApp({sourceOverlay:{'src/App.tsx':overlay}});
 try{
  const browser=await app.launch(),measurements=[];
  try{
   for(const viewport of [{width:320,height:640},{width:390,height:844}]){
    const run=await openPointingApp(browser,app,{viewport});
    try{
      const {page}=run,offer=page.getByTestId('offline-setup'),caption=page.getByTestId('voice-transcript-caption');
      await offer.waitFor();await page.waitForTimeout(1200);
      await page.screenshot({path:path.join(out,viewport.width+'-offer.png')});
      const board=await page.getByTestId('gesture-board').boundingBox(),button=await offer.boundingBox();
      assert.equal(await offer.textContent(),'仅在本机使用');
      assert.ok(button.y>=board.y+board.height&&button.y+button.height<=viewport.height&&button.height>=44);
      assert.equal(await caption.textContent(),'');
      assert.ok(await caption.getAttribute('aria-label'));
      await offer.click({trial:true});
      assert.equal((await run.audit()).microphone,0);assert.deepEqual(run.errors,[]);
      measurements.push({viewport,board,button});
      console.log('PASS local offer',viewport.width,button.y-board.y-board.height);
    }finally{await run.close()}
   }
   fs.writeFileSync(path.join(out,'offer.json'),JSON.stringify(measurements,null,2));
  }finally{await browser.close()}
 }finally{await app.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
