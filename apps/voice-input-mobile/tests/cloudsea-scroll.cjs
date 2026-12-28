const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch();
 try{
  for(const [width,height] of [[390,844],[375,667]]){
   const page=await browser.newPage({viewport:{width,height}});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(pathToFileURL(process.argv[2]).href+'?layout=split');
   await page.click('#more');await page.click('#editItem');
   await page.fill('#draftSource',Array.from({length:42},(_,i)=>'云海测试第'+(i+1)+'行').join('\n'));
   await page.click('#saveEdit');
   await page.evaluate(()=>document.querySelector('#text').scrollTop=0);
   await page.waitForTimeout(450);
   const measure=()=>page.evaluate(()=>['#text h1','#local','#divider'].map(s=>document.querySelector(s).getBoundingClientRect().top));
   const before=await measure();
   await page.hover('#text');await page.mouse.wheel(0,120);
   await page.waitForFunction(()=>document.querySelector('#thumb.visible')&&document.querySelector('#text').scrollTop===120,null,{timeout:2500});
   const after=await measure();const delta=before.map((y,i)=>y-after[i]);
   assert.deepEqual(delta,[120,0,0]);assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,height,delta,thumb:true,errors}));await page.close();
  }
 }finally{await browser.close()}
})();
