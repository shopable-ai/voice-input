'use strict';
// Resource ownership only; no ASR finality, PCM capture or document effects.
class ConnectionLease {
  constructor(config, runtime) {
    this.config = config; this.runtime = runtime;
    this.generation = 0; this.current = null; this.retry = null; this.attempts = 0;
    this.desired = false; this.disposed = false;
    this.state = {connected:false,connecting:false,error:null};
    this.resultObserver = null; this.stateObserver = null;
  }
  publish(state) {
    this.state = state;
    try { this.stateObserver?.(state); } catch (_) {}
  }
  owns(ctx) { return this.current === ctx && this.desired && !this.disposed; }
  clearRetry() {
    if (this.retry !== null) this.runtime.clearTimeout(this.retry);
    this.retry = null;
  }
  clearDeadline(ctx) {
    if (ctx.deadline !== null) this.runtime.clearTimeout(ctx.deadline);
    ctx.deadline = null;
  }
  connect() {
    if (this.disposed) return Promise.reject(Error('connection disposed'));
    if (this.current) return this.current.promise;
    this.desired = true; this.clearRetry();
    let resolve, reject;
    const promise = new Promise((a,b)=>{resolve=a;reject=b;});
    const ctx = {generation:++this.generation,socket:null,deadline:null,opened:false,ended:false,promise,resolve,reject};
    this.current = ctx;
    this.publish({connected:false,connecting:true,error:null});
    if (!this.owns(ctx)) return promise;
    try {
      const socket = this.runtime.createSocket(this.config.url); ctx.socket = socket;
      socket.onopen = () => {
        if (!this.owns(ctx) || ctx.opened) return;
        try {
          socket.send(JSON.stringify({mode:this.config.mode,chunk_size:this.config.chunkSize,
            wav_name:'stream-'+ctx.generation,is_speaking:true,
            chunk_interval:this.config.chunkInterval,audio_fs:this.config.audioFs}));
        } catch (_) { this.retire(ctx,'initialization uncertain',true); return; }
        if (!this.owns(ctx)) return;
        ctx.opened = true; this.attempts = 0; this.clearDeadline(ctx);
        ctx.resolve(ctx.generation);
        this.publish({connected:true,connecting:false,error:null});
      };
      socket.onmessage = event => {
        if (!this.owns(ctx) || !ctx.opened) return;
        let result;
        try {
          if (typeof event.data !== 'string') throw Error('non-text message');
          const raw = JSON.parse(event.data);
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('invalid envelope');
          if (raw.error != null || (raw.error_code != null && raw.error_code !== 0))
            result = {text:'',is_final:false,error:'provider-error'};
          else if (typeof raw.text === 'string' && typeof raw.is_final === 'boolean') result = raw;
          else throw Error('unverified response shape');
        } catch (_) { result = {text:'',is_final:false,error:'invalid-provider-message'}; }
        if (this.owns(ctx)) {
          try { this.resultObserver?.(result,ctx.generation); } catch (_) {}
        }
      };
      socket.onerror = () => this.retire(ctx,'socket error',true);
      socket.onclose = () => this.retire(ctx,'socket closed',true);
      ctx.deadline = this.runtime.setTimeout(()=>{
        if (!ctx.opened && ctx.deadline !== null) this.retire(ctx,'connect timeout',true);
      },10000);
    } catch (_) { this.retire(ctx,'socket creation failed',true); }
    return promise;
  }
  retire(ctx, reason, retry) {
    if (this.current !== ctx) return;
    this.current = null; this.clearDeadline(ctx);
    if (ctx.socket) {
      ctx.socket.onopen = ctx.socket.onmessage = ctx.socket.onerror = ctx.socket.onclose = null;
      try { ctx.socket.close(); } catch (_) {}
    }
    if (!ctx.opened) ctx.reject(Error(reason || 'connection closed'));
    this.publish({connected:false,connecting:false,error:reason});
    if (retry && this.desired && !this.disposed && !this.current && this.retry === null && this.attempts < 5) {
      const generation = this.generation;
      const timer = this.runtime.setTimeout(()=>{
        if (this.retry !== timer || !this.desired || this.disposed || this.current || this.generation !== generation) return;
        this.clearRetry(); this.attempts++;
        this.connect().catch(()=>{});
      },5000);
      this.retry = timer;
    }
  }
  send(message, expectedGeneration, end=false) {
    const ctx = this.current;
    const generation = ctx ? ctx.generation : this.generation;
    if (!ctx || !this.owns(ctx) || !ctx.opened || ctx.socket.readyState !== 1)
      return {status:'rejected',generation,reason:'not-open'};
    if (expectedGeneration !== generation) return {status:'rejected',generation,reason:'stale-generation'};
    if (ctx.ended) return {status:'rejected',generation,reason:'attempt-ended'};
    try { ctx.socket.send(message); }
    catch (_) {
      this.retire(ctx,'transport send uncertain',true);
      return {status:'uncertain',generation,reason:'send-threw'};
    }
    if (!this.owns(ctx)) return {status:'uncertain',generation,reason:'ownership-changed'};
    if (end) ctx.ended = true;
    return {status:'accepted-by-transport',generation};
  }
  sendAudioData(data, expectedGeneration) {
    if (Object.prototype.toString.call(data) !== '[object ArrayBuffer]' || !data.byteLength || data.byteLength % 2)
      return {status:'rejected',generation:this.generation,reason:'invalid-pcm16-frame'};
    return this.send(data,expectedGeneration);
  }
  sendEndSignal(expectedGeneration) { return this.send(JSON.stringify({is_speaking:false}),expectedGeneration,true); }
  close() {
    this.desired = false; this.clearRetry(); this.attempts = 0;
    if (this.current) this.retire(this.current,null,false);
    else this.publish({connected:false,connecting:false,error:null});
  }
  dispose() {
    this.disposed = true; this.resultObserver = this.stateObserver = null; this.close();
  }
}

class CaptureLease {
  constructor(driver, registry) {
    this.driver = driver; this.registry = registry;
    this.lease = null; this.sequence = 0; this.disposed = false; this.disposal = null; this.observer = null;
    this.state = {isRecording:false,currentTime:0,resourceState:'IDLE'};
  }
  publish(resourceState,currentTime=0,currentMetering=undefined) {
    this.state = {isRecording:resourceState==='RECORDING',currentTime,currentMetering,
      resourceState,leaseId:this.lease?.id,nativeStateUnknown:resourceState==='QUARANTINED'};
    if (!this.disposed) { try { this.observer?.(this.state); } catch (_) {} }
  }
  detach() { try { this.driver.unlisten(); } catch (_) {} }
  quarantine() {
    this.detach(); this.publish('QUARANTINED');
    // Do not unlock a native resource whose release has not been established.
  }
  start() {
    if (this.disposed) return Promise.reject(Error('capture disposed'));
    if (this.lease && !this.lease.stopRequested &&
      (this.state.resourceState==='ACQUIRING'||this.state.resourceState==='RECORDING')) return this.lease.start;
    if (this.lease || this.registry.owner) return Promise.reject(Error('capture busy or quarantined'));
    const lease = {id:++this.sequence,stopRequested:false,start:null,stop:null};
    this.lease = this.registry.owner = lease;
    lease.start = Promise.resolve().then(async()=>{
      try {
        const uri = await this.driver.start();
        if (typeof uri !== 'string' || !uri.trim() || /already recording/i.test(uri)) throw Error('native start not confirmed');
        if (lease.stopRequested || this.disposed) return;
        this.driver.listen(event=>{
          if (this.lease !== lease || this.registry.owner !== lease || lease.stopRequested ||
              this.disposed || this.state.resourceState !== 'RECORDING') return;
          this.publish('RECORDING',event.currentPosition,event.currentMetering);
        });
        this.publish('RECORDING');
      } catch (error) { this.quarantine(); throw error; }
    });
    this.publish('ACQUIRING'); return lease.start;
  }
  stop() {
    const lease = this.lease;
    if (!lease) return Promise.resolve('');
    if (lease.stop) return lease.stop;
    if (this.state.resourceState==='QUARANTINED') return Promise.reject(Error('native release not confirmed'));
    lease.stopRequested = true;
    lease.stop = lease.start.then(async()=>{
      this.detach(); this.publish('DRAINING');
      try {
        const uri = await this.driver.stop();
        if (typeof uri !== 'string' || !uri.trim() || /already stopped/i.test(uri)) throw Error('native stop not confirmed');
        if (this.registry.owner !== lease || this.lease !== lease) throw Error('capture ownership changed');
        this.registry.owner = null; this.lease = null;
        this.publish(this.disposed?'DISPOSED':'RELEASED'); return uri;
      } catch (error) { this.quarantine(); throw error; }
    });
    this.publish('STOP_REQUESTED'); return lease.stop;
  }
  dispose() {
    if (this.disposal) return this.disposal;
    this.disposed = true; this.observer = null;
    this.disposal = this.stop().then(()=>{this.publish('DISPOSED');});
    return this.disposal;
  }
}

module.exports = {ConnectionLease,CaptureLease};
