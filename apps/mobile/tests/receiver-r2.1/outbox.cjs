'use strict';
const assert=require('node:assert/strict');
const {createHash,randomUUID}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {spawnSync}=require('node:child_process');
const {ReceiverOutbox}=require('../../src/services/receiverOutbox');
const sha=s=>createHash('sha256').update(s,'utf8').digest('hex');
const open=p=>{const db=new DatabaseSync(p);db.exec('PRAGMA busy_timeout=2000; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL');return {db,box:new ReceiverOutbox(db,sha)};};
const id=randomUUID;
const pin=sha('test-only-pin');
const sample=(target=id(),epoch=id(),sender=id())=>({deliveryId:id(),segmentId:id(),senderId:sender,targetDeviceId:target,pairingEpoch:epoch,pin,kind:'segment',payload:'# 中文\r\n🙂 English'});
const receipt=(d,state='RECEIVED',applyStatus='NOT_REQUESTED',revision=1,receiptId=id())=>{const {kind,formatVersion,payload,...identity}=d;return {...identity,receiptId,revision,state,applyStatus};};
if(process.argv[2]==='kill-child'){
  const {box}=open(process.argv[3]);box.begin(process.argv[4],process.argv[5],'send');process.kill(process.pid,'SIGKILL');
}
const dir=mkdtempSync(join(tmpdir(),'vi-outbox-'));const path=join(dir,'queue.sqlite');
let {db,box}=open(path);let n=0;
const test=(name,fn)=>{fn();console.log('PASS '+name);n++;};
try{
  const a=sample(),b={...a,deliveryId:id(),segmentId:id()},c=sample();
  let d,attempt,rc;
  test('immutable UTF-8 wire, exact hash, lane sequence and duplicate enqueue',()=>{
    d=box.enqueue(a).wire;assert.equal(d.sequence,1);assert.equal(d.payload,a.payload);assert.equal(d.payloadHash,sha(a.payload));assert.equal(box.enqueue(a).wire.sequence,1);assert.equal(box.enqueue(b).wire.sequence,2);assert.equal(box.enqueue(c).wire.sequence,1);
    assert.throws(()=>box.enqueue({...a,targetDeviceId:c.targetDeviceId}),/delivery-conflict/);assert.throws(()=>box.enqueue({...a,payload:'changed'}),/delivery-conflict/);
  });
  test('reject NUL, lone surrogate, excess UTF-8 bytes and changed pin',()=>{
    for(const p of ['\0','\ud800','🙂'.repeat(16385)])assert.throws(()=>box.enqueue({...a,deliveryId:id(),payload:p}));
    assert.throws(()=>box.enqueue({...a,deliveryId:id(),pin:sha('wrong')}),/lane-identity/);
  });
  test('single lane dispatcher, no out-of-order or duplicate dispatch',()=>{
    assert.throws(()=>box.begin(b.deliveryId,id(),'send'),/sequence-blocked/);attempt=id();assert.equal(box.begin(a.deliveryId,attempt,'send').method,'POST');assert.throws(()=>box.begin(a.deliveryId,id(),'send'),/action-not-allowed/);
  });
  test('wrong pin, wrong target/hash, false APPLIED and stale attempt rejected',()=>{
    rc=receipt(d);assert.throws(()=>box.accept(a.deliveryId,attempt,sha('evil'),rc));assert.throws(()=>box.accept(a.deliveryId,attempt,pin,{...rc,targetDeviceId:c.targetDeviceId}));assert.throws(()=>box.accept(a.deliveryId,attempt,pin,{...rc,payloadHash:sha('evil')}));assert.throws(()=>box.accept(a.deliveryId,attempt,pin,{...rc,state:'APPLIED',applyStatus:'PROVED'}));assert.throws(()=>box.accept(a.deliveryId,id(),pin,rc));assert.equal(box.inspect(a.deliveryId).status,'DISPATCHING');
  });
  test('lost ACK: explicit query or same-ID retry, never silent replay',()=>{
    box.uncertain(a.deliveryId,attempt);assert.equal(box.inspect(a.deliveryId).status,'UNCONFIRMED');assert.throws(()=>box.begin(a.deliveryId,id(),'send'));assert.throws(()=>box.begin(a.deliveryId,attempt,'retry'));const q=id();assert.equal(box.begin(a.deliveryId,q,'query').method,'GET');box.uncertain(a.deliveryId,q);const retry=id();assert.deepEqual(box.begin(a.deliveryId,retry,'retry').wire,d);assert.throws(()=>box.accept(a.deliveryId,attempt,pin,rc));assert.equal(box.accept(a.deliveryId,retry,pin,rc).status,'ACKED');
  });
  test('UNKNOWN blocks same lane and re-pair; independent computer allowed',()=>{
    const t=id(),wire=box.begin(b.deliveryId,t,'send').wire;const unknown=receipt(wire,'UNKNOWN','UNCERTAIN',2);assert.equal(box.accept(b.deliveryId,t,pin,unknown).status,'BLOCKED');const later={...b,deliveryId:id(),segmentId:id()};box.enqueue(later);assert.throws(()=>box.begin(later.deliveryId,id(),'send'),/sequence-blocked/);const other=sample(a.targetDeviceId,id(),a.senderId);box.enqueue(other);assert.throws(()=>box.begin(other.deliveryId,id(),'send'),/target-unresolved/);const ct=id(),cw=box.begin(c.deliveryId,ct,'send').wire;assert.equal(box.accept(c.deliveryId,ct,pin,receipt(cw)).status,'ACKED');const q=id();box.begin(b.deliveryId,q,'query');assert.throws(()=>box.accept(b.deliveryId,q,pin,{...unknown,revision:1}));assert.throws(()=>box.accept(b.deliveryId,q,pin,{...unknown,receiptId:id(),revision:3}));assert.throws(()=>box.accept(b.deliveryId,q,pin,{...unknown,state:'RECEIVED',applyStatus:'HELD',revision:3}));assert.equal(box.accept(b.deliveryId,q,pin,{...unknown,state:'NOT_APPLIED',applyStatus:'REJECTED',revision:3}).status,'ACKED');
  });
  test('transaction abort preserves payload and next sequence',()=>{
    const x=sample();box.enqueue(x);const y={...x,deliveryId:id(),segmentId:id()};db.exec("CREATE TRIGGER deny_queue BEFORE INSERT ON vi_receiver_outbox BEGIN SELECT RAISE(ABORT,'injected'); END");assert.throws(()=>box.enqueue(y),/injected/);db.exec('DROP TRIGGER deny_queue');assert.equal(box.enqueue(y).wire.sequence,2);const t=id();box.begin(x.deliveryId,t,'send');db.exec("CREATE TRIGGER deny_ack BEFORE UPDATE ON vi_receiver_outbox BEGIN SELECT RAISE(ABORT,'injected'); END");assert.throws(()=>box.accept(x.deliveryId,t,pin,receipt(box.inspect(x.deliveryId).wire)),/injected/);assert.equal(box.inspect(x.deliveryId).status,'DISPATCHING');db.exec('DROP TRIGGER deny_ack');box.uncertain(x.deliveryId,t);
  });
  test('real SIGKILL and SQLite reopen: unresolved attempt survives, no auto POST',()=>{
    const x=sample();box.enqueue(x);const t=id();db.close();const child=spawnSync(process.execPath,[__filename,'kill-child',path,x.deliveryId,t],{encoding:'utf8'});assert.equal(child.signal,'SIGKILL',child.stderr);({db,box}=open(path));assert.equal(box.inspect(x.deliveryId).attemptId,t);assert.throws(()=>box.begin(x.deliveryId,id(),'send'));box.uncertain(x.deliveryId,t);assert.equal(box.inspect(x.deliveryId).wire.payload,x.payload);const q=id();assert.equal(box.begin(x.deliveryId,q,'query').method,'GET');assert.equal(box.accept(x.deliveryId,q,pin,receipt(box.inspect(x.deliveryId).wire)).status,'ACKED');
  });
  test('refresh RECEIVED/APPLIED without replay, serialize lane, verify exact external anchor and undo status',()=>{
    const x=sample(),y={...x,deliveryId:id(),segmentId:id()},z={...x,deliveryId:id(),segmentId:id()};
    const wire=box.enqueue(x).wire;box.enqueue(y);box.enqueue(z);
    let at=id();box.begin(x.deliveryId,at,'send');const initial=receipt(wire);
    box.accept(x.deliveryId,at,pin,initial);
    let second=id();const yw=box.begin(y.deliveryId,second,'send').wire;
    assert.throws(()=>box.begin(x.deliveryId,id(),'query'),/lane-dispatching/);
    box.accept(y.deliveryId,second,pin,receipt(yw));
    at=id();assert.equal(box.begin(x.deliveryId,at,'query').method,'GET');
    const anchor={documentId:id(),documentGeneration:1,revision:2,rangeStart:4,rangeEnd:4+Buffer.byteLength(wire.payload),rangeUnit:'utf8_bytes',rangeHash:wire.payloadHash,targetRef:'vscode'};
    const applied={...initial,state:'APPLIED',applyStatus:'PROVED',revision:3,appliedAnchor:anchor};
    assert.throws(()=>box.accept(x.deliveryId,at,pin,{...applied,appliedAnchor:{...anchor,rangeHash:sha('wrong')}}),/anchor-payload-conflict/);
    assert.throws(()=>box.accept(x.deliveryId,at,pin,{...applied,appliedAnchor:{...anchor,rangeEnd:anchor.rangeEnd+1}}),/anchor-payload-conflict/);
    assert.equal(box.accept(x.deliveryId,at,pin,applied).receipt.state,'APPLIED');
    at=id();box.begin(x.deliveryId,at,'query');
    const unknown={...applied,state:'UNKNOWN',applyStatus:'UNCERTAIN',revision:4};
    assert.equal(box.accept(x.deliveryId,at,pin,unknown).status,'BLOCKED');
    assert.throws(()=>box.begin(z.deliveryId,id(),'send'),/sequence-blocked/);
    assert.equal(box.listLane(x.senderId,x.targetDeviceId,x.pairingEpoch)[0].receiptState,'UNKNOWN');
    at=id();box.begin(x.deliveryId,at,'query');
    const undone={...applied,state:'UNDONE',applyStatus:'UNDONE',revision:5};
    assert.equal(box.accept(x.deliveryId,at,pin,undone).status,'ACKED');
    assert.throws(()=>box.begin(x.deliveryId,id(),'query'),/action-not-allowed/);
    assert.deepEqual(box.listLane(x.senderId,x.targetDeviceId,x.pairingEpoch).map(x=>x.sequence),[1,2,3]);
    assert.equal(box.begin(z.deliveryId,id(),'send').method,'POST');
  });
  test('freeze the native binding through SQLite reopen and require matching application proof',()=>{
    const x={...sample(),targetBindingId:id()};
    const wire=box.enqueue(x).wire;
    assert.equal(wire.targetBindingId,x.targetBindingId);
    assert.throws(()=>box.enqueue({...x,targetBindingId:id()}),/delivery-conflict/);
    assert.throws(()=>box.enqueue({...sample(),targetBindingId:''}),/invalid-target-binding/);
    db.close();
    ({db,box}=open(path));
    const attempt=id();
    assert.deepEqual(box.begin(x.deliveryId,attempt,'send').wire,wire);
    const anchor={documentId:x.targetBindingId,documentGeneration:1,revision:1,rangeStart:4,rangeEnd:4+Buffer.byteLength(x.payload),rangeUnit:'utf8_bytes',rangeHash:wire.payloadHash,targetRef:'macos_ax'};
    const applied={...receipt(wire,'APPLIED','PROVED',2),appliedAnchor:anchor};
    assert.throws(()=>box.accept(x.deliveryId,attempt,pin,{...applied,appliedAnchor:{...anchor,documentId:id()}}),/anchor-binding-conflict/);
    assert.throws(()=>box.accept(x.deliveryId,attempt,pin,{...applied,appliedAnchor:{...anchor,targetRef:'controlled-editor'}}),/anchor-binding-conflict/);
    assert.throws(()=>box.accept(x.deliveryId,attempt,pin,{...applied,appliedAnchor:{...anchor,rangeHash:sha('wrong')}}),/anchor-payload-conflict/);
    assert.equal(box.accept(x.deliveryId,attempt,pin,applied).status,'ACKED');
    const delayed={...x,deliveryId:id(),segmentId:id()};
    const next={...delayed,deliveryId:id(),segmentId:id(),targetBindingId:id()};
    const delayedWire=box.enqueue(delayed).wire;
    box.enqueue(next);
    const delayedAttempt=id();
    box.begin(delayed.deliveryId,delayedAttempt,'send');
    box.uncertain(delayed.deliveryId,delayedAttempt);
    assert.throws(()=>box.begin(next.deliveryId,id(),'send'),/sequence-blocked/);
    const query=id();
    assert.equal(box.begin(delayed.deliveryId,query,'query').method,'GET');
    const rejected={...receipt(delayedWire,'NOT_APPLIED','REJECTED'),errorCode:'TARGET_BINDING_CHANGED'};
    assert.throws(()=>box.accept(delayed.deliveryId,query,pin,{...rejected,state:'APPLIED',applyStatus:'PROVED'}),/invalid-binding-rejection/);
    assert.equal(box.accept(delayed.deliveryId,query,pin,rejected).status,'ACKED');
    db.close();
    ({db,box}=open(path));
    assert.equal(box.inspect(delayed.deliveryId).receipt.errorCode,'TARGET_BINDING_CHANGED');
    assert.equal(box.inspect(delayed.deliveryId).wire.payload,delayed.payload);
    assert.equal(box.begin(next.deliveryId,id(),'send').wire.targetBindingId,next.targetBindingId);
  });
  test('an acknowledged segment still blocks a bound write until application or rejection is proved',()=>{
    for(const boundFirst of [true,false]){
      const original=sample();
      const first={...original,...(boundFirst?{targetBindingId:id()}:{})};
      const next={...original,deliveryId:id(),segmentId:id(),...(boundFirst?{}:{targetBindingId:id()})};
      const nextEpoch={...next,deliveryId:id(),segmentId:id(),pairingEpoch:id()};
      const independent={...sample(),targetBindingId:id()};
      const wire=box.enqueue(first).wire;
      const nextWire=box.enqueue(next).wire;
      box.enqueue(nextEpoch);
      box.enqueue(independent);
      const attempt=id();
      box.begin(first.deliveryId,attempt,'send');
      const received=receipt(wire,'RECEIVED','HELD');
      assert.equal(box.accept(first.deliveryId,attempt,pin,received).status,'ACKED');
      db.close();
      ({db,box}=open(path));
      assert.throws(()=>box.begin(next.deliveryId,id(),'send'),/sequence-blocked/);
      assert.throws(()=>box.begin(nextEpoch.deliveryId,id(),'send'),/target-unresolved/);
      assert.equal(box.inspect(next.deliveryId).status,'PENDING');
      assert.equal(box.inspect(nextEpoch.deliveryId).status,'PENDING');
      assert.equal(box.begin(independent.deliveryId,id(),'send').method,'POST');
      const query=id();
      assert.equal(box.begin(first.deliveryId,query,'query').method,'GET');
      const rejected={...received,revision:2,state:'NOT_APPLIED',applyStatus:'REJECTED'};
      assert.equal(box.accept(first.deliveryId,query,pin,rejected).status,'ACKED');
      const later=box.begin(next.deliveryId,id(),'send');
      assert.equal(later.method,'POST');
      assert.deepEqual(later.wire,nextWire);
    }
  });
  test('copy-only proof releases bound writes without claiming application',()=>{
    const copy=sample();
    const bound={...copy,deliveryId:id(),segmentId:id(),targetBindingId:id()};
    const newEpoch={...bound,deliveryId:id(),segmentId:id(),pairingEpoch:id()};
    const copyWire=box.enqueue(copy).wire;
    box.enqueue(bound);
    box.enqueue(newEpoch);
    let at=id();
    box.begin(copy.deliveryId,at,'send');
    const beforeUpgrade=receipt(copyWire);
    assert.equal(box.accept(copy.deliveryId,at,pin,beforeUpgrade).status,'ACKED');
    assert.throws(()=>box.begin(bound.deliveryId,id(),'send'),/sequence-blocked/);
    assert.throws(()=>box.begin(newEpoch.deliveryId,id(),'send'),/target-unresolved/);
    at=id();
    box.begin(copy.deliveryId,at,'query');
    assert.throws(()=>box.accept(copy.deliveryId,at,pin,{...beforeUpgrade,applyStatus:'HELD',copyOnly:true}),/invalid-copy-only-receipt/);
    const accepted=box.accept(copy.deliveryId,at,pin,{...beforeUpgrade,copyOnly:true});
    assert.equal(accepted.receipt.state,'RECEIVED');
    assert.equal(accepted.receipt.copyOnly,true);
    at=id();
    box.begin(copy.deliveryId,at,'query');
    assert.equal(box.uncertain(copy.deliveryId,at).status,'ACKED');
    at=id();
    const boundWire=box.begin(bound.deliveryId,at,'send').wire;
    assert.throws(()=>box.accept(bound.deliveryId,at,pin,{...receipt(boundWire),copyOnly:true}),/invalid-copy-only-receipt/);
    box.accept(bound.deliveryId,at,pin,receipt(boundWire,'NOT_APPLIED','REJECTED'));
    assert.equal(box.begin(newEpoch.deliveryId,id(),'send').method,'POST');
  });
  console.log(`${n} tests passed; real SQLite disk and child SIGKILL; no native/TLS/phone claims`);
}finally{db.close();rmSync(dir,{recursive:true,force:true});}
