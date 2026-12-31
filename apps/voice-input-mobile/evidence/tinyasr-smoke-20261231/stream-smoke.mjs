import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import {spawn} from 'node:child_process'; import {once} from 'node:events';
const root='/tmp/tinyasr-smoke.GmAm', sleep=ms=>new Promise(r=>setTimeout(r,ms)); 
const httpRequests=[]; const server=http.createServer((q,r)=>{httpRequests.push({method:q.method,url:q.url});const u=new URL(q.url,'http://127.0.0.1'); const p=path.resolve(root,'.'+(u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname)); if(!p.startsWith(root+'/')||!fs.existsSync(p)){r.writeHead(404);r.end();return;} const headers={'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Resource-Policy':'same-origin','Content-Length':fs.statSync(p).size,'Content-Type':p.endsWith('.wasm')?'application/wasm':p.endsWith('.html')?'text/html':p.endsWith('.js')?'application/javascript':'application/octet-stream'}; r.writeHead(200,headers); fs.createReadStream(p).pipe(r);});
server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-first-run','--disable-background-networking','--disable-component-update','--disable-sync','--disable-default-apps','--disable-extensions','--disable-background-timer-throttling','--disable-renderer-backgrounding','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--user-data-dir='+root+'/stream-profile','--remote-debugging-port=0','about:blank'],{stdio:['ignore','ignore','pipe']});chrome.stderr.on('data',()=>{});
try {
 let addr; for(let i=0;i<60;i++){try{addr=fs.readFileSync(root+'/stream-profile/DevToolsActivePort','utf8').split('\n')[0];if(addr)break;}catch{}await sleep(100);}
 if(!addr)throw Error('Chrome did not expose DevTools');
 const tabs=await (await fetch('http://127.0.0.1:'+addr+'/json/list')).json();const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl); await once(ws,'open');let id=0;const pending=new Map();const requests=[];
 ws.addEventListener('message',({data})=>{let x=JSON.parse(data);if(x.method==='Network.requestWillBeSent')requests.push({url:x.params.request.url,method:x.params.request.method});if(x.id){const cb=pending.get(x.id);pending.delete(x.id);cb(x);} });
 function send(method,params={}){return new Promise((resolve,reject)=>{let n=++id;pending.set(n,x=>x.error?reject(Error(JSON.stringify(x.error))):resolve(x.result));ws.send(JSON.stringify({id:n,method,params}));});}
 async function ev(expression){let x=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(x.exceptionDetails) throw Error(JSON.stringify(x.exceptionDetails));return x.result.value;}
 await send('Page.enable');await send('Network.enable');await send('Page.navigate',{url:base+'/web/'});
 let v;for(let i=0;i<60;i++){await sleep(250);v=await ev("document.querySelector('#status')?.innerText");if(v?.startsWith('Ready'))break;}
 console.log('init',v);if(!v?.startsWith('Ready'))throw Error(v);
 const data=await ev("(()=>{const i=[...document.querySelectorAll('#model option')].find(x=>x.textContent.includes('Chinese (Simplified'));document.querySelector('#model').value=i.value;document.querySelector('#model').dispatchEvent(new Event('change'));document.querySelector('#lang').value='zh-Hans';return {model:i.textContent,lang:document.querySelector('#lang').value,threads:crossOriginIsolated};})()");
 console.log(data);

 const prepared=await ev(`(async()=>{
  const mi=MODELS.findIndex(m=>m.file==='zh.tzf');await getModel(mi);
  window.streamSamples={};
  for(const name of ['speech.wav','stream-mixed.wav']){
   const raw=await (await fetch('../'+name)).arrayBuffer();
   const tmp=new AudioContext();const dec=await tmp.decodeAudioData(raw);await tmp.close();
   const off=new OfflineAudioContext(1,Math.ceil(dec.duration*16000),16000),s=off.createBufferSource();s.buffer=dec;s.connect(off.destination);s.start();
   window.streamSamples[name]=(await off.startRendering()).getChannelData(0).slice();
  }
  return Object.fromEntries(Object.entries(window.streamSamples).map(([name,a])=>[name,a.length/16000]));
 })()`);
 console.log('prepared',prepared,'HTTP',httpRequests.map(x=>x.url));
 const httpBefore=httpRequests.length,reqBefore=requests.length;
 // Browser-wide external DNS disabled; block all page requests after preloading; stop loopback HTTP completely.
 await send('Network.setBlockedURLs',{urls:['*']}); await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 server.closeAllConnections();await new Promise(r=>server.close(r));
 const results=[];
 for (const name of Object.keys(prepared)){
   const result=await ev(`(async()=>{
    const name=${JSON.stringify(name)}, audio=window.streamSamples[name], step=640;
    clearText();let chunks=[],queue=[],timeline=[],partials=[],display=[],lastPartial='',lastRender='',errors=[],commits=[],sent=0,received=0,releaseAt=null;
    const join=ws=>ws.map((w,i)=>(i&&!w.join?' ':'')+w.text).join('');
    const t0=performance.now();let stoppedResolve;const stopped=new Promise(r=>stoppedResolve=r);
    const listener=event=>{
     const m=event.data, wall=performance.now()-t0;
     if(m.type==='error'){errors.push(m.text);stoppedResolve();return;}
     if(m.type==='stopped'){stoppedResolve();return;}
     if(m.type!=='events')return;
     const cap=queue.shift()||{audio_ms:audio.length/16,sent_ms:releaseAt,is_stop:true};if(!cap.is_stop)received++;
     for(const e of m.ev){
      const record={wall_ms:Math.round(wall*100)/100,audio_ms:cap.audio_ms,sent_ms:cap.sent_ms,type:e.type,data:e};
      if(e.type==='partial'){
       const value=join([...(e.open||[]),...(e.tail||[])]);
       record.text=value;
       if(value && value!==lastPartial)partials.push({wall_ms:record.wall_ms,audio_ms:record.audio_ms,text:value,revision:!!lastPartial&&!value.startsWith(lastPartial)});
       lastPartial=value;
      }else if(e.type==='commit'||e.type==='replace'){record.text=join(e.words||[]);commits.push(record);lastPartial='';}
      timeline.push(record);
     }
     const content=document.querySelector('#out')?.innerText||'';
     if(content!==lastRender&& !content.startsWith('Transcript appears')){display.push({wall_ms:Math.round(wall*100)/100,audio_ms:cap.audio_ms,text:content});lastRender=content;}
    };
    worker.addEventListener('message',listener);
    worker.postMessage({type:'start',file:'zh.tzf',lang:'zh-Hans'});
    const delay=ms=>new Promise(r=>setTimeout(r,Math.max(0,ms)));
    for(let off=0;off<audio.length;off+=step){
     const end=Math.min(off+step,audio.length),x=audio.slice(off,end),due=end/16;
     await delay(t0+due-performance.now());
     const sentMs=performance.now()-t0;queue.push({audio_ms:due,sent_ms:Math.round(sentMs*100)/100});
     chunks.push({audio_ms:due,sent_ms:Math.round(sentMs*100)/100,lateness_ms:Math.round((sentMs-due)*100)/100});sent++;
     worker.postMessage({type:'audio',x},[x.buffer]);
    }
    releaseAt=performance.now()-t0;worker.postMessage({type:'stop'});
    await Promise.race([stopped,delay(15000)]);
    worker.removeEventListener('message',listener);
    const stopAt=performance.now()-t0, first=partials[0]||null, final=document.querySelector('#out')?.innerText||'';
    return {name,audio_seconds:audio.length/16000,chunk_ms:40,chunk_count:sent,received_chunk_results:received,first_nonempty_partial:first,distinct_nonempty_partial_count:partials.length,partial_revisions:partials.filter(p=>p.revision).length,release_wall_ms:Math.round(releaseAt*100)/100,stop_ack_wall_ms:Math.round(stopAt*100)/100,final_after_release_ms:Math.round((stopAt-releaseAt)*100)/100,final_text:final,done:received===sent&&!errors.length&&stopAt-releaseAt<15000,max_chunk_lateness_ms:Math.max(...chunks.map(x=>x.lateness_ms)),partials,commits,display,events:timeline,errors};
   })()`);
   console.log(JSON.stringify({name,result:{...result,events:undefined,partials:undefined,commits:undefined,display:undefined}},null,2));results.push(result);
 }
 const report={mode:'official WASM live worker start/audio/stop, fixed zh-Hans, 640 PCM samples per real-time scheduled 40ms chunk; not microphone',device:'ShopMe MacBook Pro M2 Max, four-thread headless Chrome, official browser demo BEAM=1',references:{'speech.wav':'你好，今天我们测试语音输入。请在下午三点半完成项目报告。','stream-mixed.wav':'请在下午三点四十五分运行 React 和 Python。今天需要提交 API 测试报告。'},prep:prepared,network:{preload_http_requests:httpRequests.slice(0,httpBefore),post_block_http_requests:httpRequests.slice(httpBefore),cdp_requests_during_stream:requests.slice(reqBefore),cdp_offline:true,host_resolver_external_dns_disabled:true,loopback_server_stopped_before_audio:true,limitations:'Not system-wide packet capture; test data already resident in memory before offline switch.'},results};
 fs.writeFileSync(root+'/stream-smoke-result.json',JSON.stringify(report,null,2)+'\n');console.log('saved',root+'/stream-smoke-result.json', 'network',report.network);
 ws.close();
} finally {chrome.kill();server.close();}
