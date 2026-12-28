// Test-only signal tap. No system sound, microphone or screen capture.
module.exports=async function probe(page,{record=false}={}){
  const errors=[],net=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(!/^(file:|data:)/.test(r.url()))net.push(r.url())});
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,160))});
  await page.addInitScript(record=>{
    const report=window.stats={contacts:[],sources:[],blocks:[],live:0,mic:0,rate:0};
    window.samplesOut=[];
    if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{report.mic++;throw Error('No media inputs')};
    const wrap=window.AudioContext;
    window.AudioContext=new Proxy(wrap,{construct(target,args){
      report.live++;
      return Reflect.construct(target,args);
    }});
    const route=AudioNode.prototype.connect;
    AudioNode.prototype.connect=function(dest,...extra){
      // A zero-gain sink keeps the real speaker silent. The signal tap stays upstream.
      if (dest !== this.context.destination) return route.call(this,dest,...extra);
      const sink=this.context.createGain();
      sink.gain.value=0;
      route.call(this,sink,...extra);
      route.call(sink,dest);
      if(this instanceof GainNode && dest===this.context.destination){
        const ctx=this.context, capture=ctx.createScriptProcessor(1024,1,1);
        report.rate=ctx.sampleRate;
        window.testTap=capture;
        route.call(this,capture);
        route.call(capture,sink);
        capture.onaudioprocess=event=>{
          const data=event.inputBuffer.getChannelData(0);
          const block={at:performance.now(),context:ctx.currentTime,play:event.playbackTime,peak:0,rms:0};
          for(let n=0;n<data.length;n++){
            const a=Math.abs(data[n]);
            if(a>.001&&block.first==null)block.first=n;
            block.peak=Math.max(a,block.peak);block.rms+=a*a;
          }
          block.rms=Math.sqrt(block.rms/data.length);
          report.blocks.push(block);
          if(record)window.samplesOut.push(btoa(String.fromCharCode(...new Uint8Array(data.buffer,data.byteOffset,data.byteLength))));
        };
      }
      return dest;
    };
    const start=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(...args){
      report.sources.push({sample:Array.from(buffers.entries()).find(([name,buf])=>buf===this.buffer)?.[0],at:performance.now(),context:this.context.currentTime,duration:this.buffer.duration,state:this.context.state});
      return start.apply(this,args);
    };
    window.addEventListener('DOMContentLoaded',()=>{
      document.querySelector('#hit')?.addEventListener('contact',e=>{
        report.contacts.push({...e.detail,metalGlint:e.detail.kind!=='wood'&&!!document.querySelector('#'+e.detail.kind+' span svg'),notes:document.querySelector('#notes').childElementCount,rendered:!document.querySelector('#wood').hidden});
      });
    });
  },record);
  return {errors,net}
};
