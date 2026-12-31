import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import {spawn} from 'node:child_process'; import {once} from 'node:events';
const root='/tmp/tinyasr-smoke.GmAm', sleep=ms=>new Promise(r=>setTimeout(r,ms)); 
const server=http.createServer((q,r)=>{const u=new URL(q.url,'http://127.0.0.1'); const p=path.resolve(root,'.'+(u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname)); if(!p.startsWith(root+'/')||!fs.existsSync(p)){r.writeHead(404);r.end();return;} const headers={'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Resource-Policy':'same-origin','Content-Length':fs.statSync(p).size,'Content-Type':p.endsWith('.wasm')?'application/wasm':p.endsWith('.html')?'text/html':p.endsWith('.js')?'application/javascript':'application/octet-stream'}; r.writeHead(200,headers); fs.createReadStream(p).pipe(r);});
server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-first-run','--disable-background-networking','--disable-component-update','--disable-sync','--disable-default-apps','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--user-data-dir='+root+'/profile','--remote-debugging-port=0','about:blank'],{stdio:['ignore','ignore','pipe']});chrome.stderr.on('data',()=>{});
try {
 let addr; for(let i=0;i<60;i++){try{addr=fs.readFileSync(root+'/profile/DevToolsActivePort','utf8').split('\n')[0];if(addr)break;}catch{}await sleep(100);}
 if(!addr)throw Error('Chrome did not expose DevTools');
 const tabs=await (await fetch('http://127.0.0.1:'+addr+'/json/list')).json();const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl); await once(ws,'open');let id=0;const pending=new Map();
 ws.addEventListener('message',({data})=>{let x=JSON.parse(data);if(x.id){const cb=pending.get(x.id);pending.delete(x.id);cb(x);} });
 function send(method,params={}){return new Promise((resolve,reject)=>{let n=++id;pending.set(n,x=>x.error?reject(Error(JSON.stringify(x.error))):resolve(x.result));ws.send(JSON.stringify({id:n,method,params}));});}
 async function ev(expression){let x=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(x.exceptionDetails) throw Error(JSON.stringify(x.exceptionDetails));return x.result.value;}
 await send('Page.enable');await send('Page.navigate',{url:base+'/web/'});
 let v;for(let i=0;i<60;i++){await sleep(250);v=await ev("document.querySelector('#status')?.innerText");if(v?.startsWith('Ready'))break;}
 console.log('init',v);if(!v?.startsWith('Ready'))throw Error(v);
 const data=await ev("(()=>{const i=[...document.querySelectorAll('#model option')].find(x=>x.textContent.includes('Chinese (Simplified'));document.querySelector('#model').value=i.value;document.querySelector('#model').dispatchEvent(new Event('change'));document.querySelector('#lang').value='zh-Hans';return {model:i.textContent,lang:document.querySelector('#lang').value,threads:crossOriginIsolated};})()");
 console.log(data);
 const start=Date.now();await send('DOM.enable');const d=await send('DOM.getDocument');const f=await send('DOM.querySelector',{nodeId:d.root.nodeId,selector:'#file'});await send('DOM.setFileInputFiles',{nodeId:f.nodeId,files:[root+'/speech.wav']}); 
 let state;for(let i=0;i<120;i++){await sleep(250);state=await ev("({status:document.querySelector('#status')?.innerText,dl:document.querySelector('#dl')?.hidden?'':document.querySelector('#dl')?.innerText,out:document.querySelector('#out')?.innerText,words:[...document.querySelectorAll('#out [data-t]')].map(e=>[e.innerText,e.dataset.t])})");if(state.status?.startsWith('Done')||state.status?.startsWith('Error')||state.status?.startsWith('Could not'))break;}
 console.log(JSON.stringify({elapsed_ms:Date.now()-start,...state},null,2));ws.close();
} finally {chrome.kill();server.close();}
