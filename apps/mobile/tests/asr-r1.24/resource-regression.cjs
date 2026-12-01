'use strict';
// node apps/mobile/tests/asr-r1.24/resource-regression.cjs
const {ConnectionLease,CaptureLease}=require('../../src/services/resourceLifecycle.js');
async function runRegression(ConnectionLease,CaptureLease,emit) {
  const check=(c,m='assertion failed')=>{if(!c)throw Error(m);};
  const rejects=async p=>{let failed=false;try{await p;}catch(_){failed=true;}check(failed,'expected rejection');};
  const turn=()=>Promise.resolve();
  function ws() {
    const sockets=[], timers=new Map(); let next=0;
    class Socket {
      constructor(){this.readyState=0;this.sent=[];this.throwSend=false;sockets.push(this);}
      send(data){check(this.readyState===1,'socket not open');if(this.throwSend)throw Error('fixture send');this.sent.push(data);}
      close(){this.readyState=3;}
      open(){this.readyState=1;this.onopen?.();}
      message(data){this.onmessage?.({data:JSON.stringify(data)});}
    }
    const service=new ConnectionLease({url:'ws://fixture.invalid',mode:'online',chunkSize:[5,10,5],chunkInterval:10,audioFs:16000},
      {createSocket:()=>new Socket(),setTimeout:(fn,ms)=>{const id=++next;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id)});
    return {service,sockets,timers,async open(){const p=service.connect();sockets.at(-1).open();return p;},
      fire(ms){const entry=[...timers].find(([,v])=>v.ms===ms);check(entry,'missing timer '+ms);timers.delete(entry[0]);entry[1].fn();}};
  }
  function audio(registry={owner:null}) {
    const starts=[],states=[];let listener,stopCalls=0,fail=false;
    const service=new CaptureLease({start:()=>new Promise((resolve,reject)=>starts.push({resolve,reject})),
      stop:async()=>{stopCalls++;if(fail)throw Error('fixture stop');return 'fixture.wav';},
      listen:cb=>{listener=cb;},unlisten:()=>{listener=null;}},registry);
    service.observer=state=>states.push(state.resourceState);
    return {service,registry,starts,states,get stopCalls(){return stopCalls;},get listener(){return listener;},fail(){fail=true;}};
  }
  const tests=[
    ['T37-component','empty final and error forwarded',async()=>{
      const f=ws(),seen=[];f.service.resultObserver=(r,g)=>seen.push([r,g]);await f.open();
      f.sockets[0].message({text:'',is_final:true});f.sockets[0].message({error:'denied',is_final:true});
      check(seen.length===2&&seen[0][0].text===''&&seen[0][0].is_final&&seen[0][1]===1);
      check(seen[1][0].error==='provider-error'&&!seen[1][0].is_final);f.service.close();
    }],
    ['T38','single flight and single initialization',async()=>{
      const f=ws(),a=f.service.connect(),b=f.service.connect();check(a===b&&f.sockets.length===1);
      f.sockets[0].open();check(await a===1&&await b===1&&f.sockets[0].sent.length===1);f.service.close();
    }],
    ['T39','old generation result suppressed',async()=>{
      const f=ws(),seen=[];f.service.resultObserver=(r,g)=>seen.push([r.text,g]);await f.open();
      const stale=f.sockets[0].onmessage;f.service.close();await f.open();
      stale({data:'{"text":"old","is_final":true}'});f.sockets[1].message({text:'new',is_final:true});
      check(seen.length===1&&seen[0][0]==='new'&&seen[0][1]===2);f.service.close();
    }],
    ['T40','close rejects pending and invalidates retry',async()=>{
      const f=ws(),p=f.service.connect(),deadline=[...f.timers.values()][0].fn;
      f.service.close();await rejects(p);deadline();check(f.sockets.length===1&&f.timers.size===0);
      await f.open();f.sockets[1].onclose();const retry=[...f.timers.values()][0].fn;
      f.service.close();retry();check(f.sockets.length===2&&f.timers.size===0);
    }],
    ['T41','stale close/error cannot change new state',async()=>{
      const f=ws();await f.open();const {onclose,onerror}=f.sockets[0];f.service.close();await f.open();
      onclose();onerror();check(f.service.state.connected&&f.timers.size===0);f.service.close();
    }],
    ['T42','deadline, retry and disposal clean timers',async()=>{
      const f=ws(),p=f.service.connect();f.fire(10000);await rejects(p);check(f.timers.size===1);
      f.fire(5000);check(f.sockets.length===2);const stale=[...f.timers.values()][0].fn;
      f.sockets[1].open();await turn();stale();check(f.timers.size===0&&f.service.state.connected);
      f.service.dispose();check(f.timers.size===0);await rejects(f.service.connect());
    }],
    ['T43','typed sends, stale frame, one end, uncertainty',async()=>{
      const f=ws();check(f.service.sendAudioData(new ArrayBuffer(2),1).status==='rejected');
      check(f.service.sendEndSignal(1).status==='rejected');const g=await f.open();
      check(f.service.sendAudioData(new ArrayBuffer(3),g).status==='rejected');
      check(f.service.sendAudioData(new ArrayBuffer(2),g).status==='accepted-by-transport');
      check(f.service.sendEndSignal(g).status==='accepted-by-transport');
      check(f.service.sendEndSignal(g).status==='rejected'&&f.sockets[0].sent.length===3);
      check(f.service.sendAudioData(new ArrayBuffer(2),g).status==='rejected');
      f.service.close();const g2=await f.open();check(f.service.sendAudioData(new ArrayBuffer(2),g).reason==='stale-generation');
      check(f.service.sendEndSignal(g).reason==='stale-generation');f.sockets[1].throwSend=true;
      check(f.service.sendAudioData(new ArrayBuffer(2),g2).status==='uncertain'&&!f.service.state.connected);f.service.close();
    }],
    ['T44','early stop shares pending release',async()=>{
      const f=audio(),p=f.service.start();await turn();const a=f.service.stop(),b=f.service.stop();
      check(a===b&&f.stopCalls===0);f.starts[0].resolve('fixture.wav');await Promise.all([p,a,b]);
      check(f.stopCalls===1&&!f.service.state.isRecording&&f.registry.owner===null&&!f.states.includes('RECORDING'));
    }],
    ['T45','early dispose releases and suppresses observers',async()=>{
      const f=audio(),p=f.service.start();await turn();const n=f.states.length,d=f.service.dispose();
      f.starts[0].resolve('fixture.wav');await Promise.all([p,d]);
      check(f.stopCalls===1&&f.registry.owner===null&&f.states.length===n&&f.service.state.resourceState==='DISPOSED');
      await rejects(f.service.start());
    }],
    ['T46','single native start and cross-instance ownership',async()=>{
      const f=audio(),other=audio(f.registry),a=f.service.start(),b=f.service.start();check(a===b);
      await turn();check(f.starts.length===1);await rejects(other.service.start());
      f.starts[0].resolve('fixture.wav');await a;const old=f.listener;await f.service.stop();
      const p=other.service.start();await turn();other.starts[0].resolve('other.wav');await p;
      old({currentPosition:100});check(!f.service.state.isRecording&&other.service.state.isRecording);
      await other.service.stop();
    }],
    ['T48','stop failure quarantines across instances',async()=>{
      const f=audio(),other=audio(f.registry),p=f.service.start();await turn();f.starts[0].resolve('fixture.wav');await p;
      f.fail();await rejects(f.service.stop());check(f.service.state.resourceState==='QUARANTINED'&&f.service.state.nativeStateUnknown&&f.registry.owner);
      await rejects(f.service.start());await rejects(other.service.start());await rejects(f.service.dispose());check(f.stopCalls===1);
    }],
    ['R1.24-extra-01','start failure does not guess release',async()=>{
      const f=audio(),p=f.service.start();await turn();f.starts[0].reject(Error('unknown native start'));await rejects(p);
      check(f.service.state.resourceState==='QUARANTINED'&&f.registry.owner);await rejects(f.service.start());
    }],
    ['R1.24-extra-02','invalid envelope is not terminal',async()=>{
      const f=ws(),seen=[];f.service.resultObserver=r=>seen.push(r);await f.open();f.sockets[0].message({text:'partial'});
      check(seen.length===1&&!seen[0].is_final&&seen[0].error==='invalid-provider-message');f.service.close();
    }],
    ['R1.24-extra-03','dispose unowned instance cannot free another',async()=>{
      const f=audio(),other=audio(f.registry),p=other.service.start();await turn();other.starts[0].resolve('other.wav');await p;
      await f.service.dispose();check(other.service.state.isRecording&&f.registry.owner);await other.service.stop();
    }]
  ];
  for(const [id,label,fn] of tests){try{await fn();emit(id+' PASS [controlled component] '+label);}catch(e){throw Error(id+' '+e.message);}}
  return tests.length;
}
runRegression(ConnectionLease,CaptureLease,console.log).then(n=>console.log(n+' controlled scenarios passed; no device/ASR/DB acceptance')).catch(e=>{console.error(e);process.exitCode=1;});
