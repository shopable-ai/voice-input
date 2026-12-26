const {chromium}=require('playwright');
const fs=require('node:fs');
const origin='http://127.0.0.1:19170';
const path=process.argv[2];
const executablePath='/Applications/ego lite.app/Contents/MacOS/ego lite';
(async()=>{
 const browser=await chromium.launch({executablePath});
 try{
 const c=await browser.newContext({viewport:{width:390,height:844},locale:'zh-CN',hasTouch:true});
 await c.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 const page=await c.newPage();page.setDefaultTimeout(15000);
 const log=[];
 const read=async(name)=>{await page.waitForTimeout(650);const body=await page.locator('body').innerText();console.log(name,body);log.push({name,body,permission:await page.evaluate(async()=>(await navigator.permissions.query({name:'microphone'})).state)});await page.screenshot({path:path+'/'+name+'.png'});fs.writeFileSync(path+'/steps.json',JSON.stringify(log,null,2))};
 const button=(name)=>page.getByRole('button',{name,exact:true});
 const build=page.waitForResponse(r=>r.url().includes('index.ts.bundle'),{timeout:120000});
 await page.goto(origin,{timeout:120000});
 fs.writeFileSync(path+'/sha256.txt',require('node:crypto').createHash('sha256').update(await(await build).body()).digest('hex'));
 await button('展开右侧设备').waitFor({timeout:60000});await page.getByText('文稿为空',{exact:true}).waitFor();await read('01-start');
 await page.getByTestId('voice-pane').press('Enter');await read('02-press');
 await button('展开右侧设备').click();await read('03-devices');
 await page.getByTestId('device-rail-motion-local').click();await read('04-local');
 await page.getByTestId('voice-pane').press('Enter');await read('05-press');
 await page.getByTestId('voice-settings').click();await read('06-voice');
 await c.close();
 } finally{await browser.close()}
})();
