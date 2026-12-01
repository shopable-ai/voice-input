'use strict';
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vscode=require('vscode');
const {adapter}=require('../extension.cjs');
const {snapshot,hash,append,inverse}=require('../core.cjs');

function withDeadline(promise,ms){
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('fixture-timeout')),ms);})]).finally(()=>clearTimeout(timer));
}
async function run(){
  const binary=process.env.VOICE_INPUT_RECEIVER_BINARY;
  assert.ok(binary,'receiver binary required');
  const fixture=spawn('python3',[path.resolve(__dirname,'../../../tests/vscode_fixture.py'),binary],{stdio:['pipe','pipe','pipe']});
  const exited=new Promise(resolve=>fixture.once('exit',resolve));
  const lines=readline.createInterface({input:fixture.stdout})[Symbol.asyncIterator]();
  let temp,doc,connection,session;
  async function read(){
    const row=await withDeadline(lines.next(),12000);
    assert.equal(row.done,false,'fixture ended');
    return JSON.parse(row.value);
  }
  async function send(q){
    fixture.stdin.write(JSON.stringify(q)+'\n');
    const res=await read();
    assert.equal(res.ok,true,res.error||'fixture rejected');
    return res.value;
  }
  async function local(route,body,status=200){
    const res=await fetch(connection.origin+route,{method:body===undefined?'GET':'POST',redirect:'error',
      headers:{Authorization:'Bearer '+connection.token,'Content-Type':'application/json'},
      body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(3000)});
    assert.equal(res.status,status,'local '+route);
    return res.json();
  }
  try{
    const info=await read(),u=new URL(info.adapter);
    assert.equal(u.hostname,'127.0.0.1');assert.equal(u.protocol,'http:');
    connection={origin:u.origin,token:u.hash.slice(1)};
    const state=await local('/external/state');
    assert.equal(state.deviceId,info.device);
    assert.ok(state.peers.some(p=>p.epoch===info.epoch&&p.senderId===info.sender));
    temp=fs.mkdtempSync(path.join(os.tmpdir(),'voice-input-real-editor-'));
    const file=path.join(temp,'voice.md'),prefix='用户原有内容\n';
    fs.writeFileSync(file,prefix,'utf8');
    doc=await vscode.workspace.openTextDocument(vscode.Uri.file(file));
    const editor=await vscode.window.showTextDocument(doc,{preview:false,preserveFocus:false});
    await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
    const end=doc.positionAt(doc.getText().length);
    editor.selection=new vscode.Selection(end,end);
    const target=adapter(editor);
    for(let i=0;i<30&&!target.read();i++)await new Promise(resolve=>setTimeout(resolve,100));
    const initial=target.read();
    assert.ok(initial,'actual editor must be focused and authorized; no focus bypass');
    let expected=snapshot(initial.text,initial.revision),text=prefix;
    session=(await local('/external/bind',{epoch:info.epoch,documentId:randomUUID(),allowUndo:true,...expected})).session;
    const parts=['# 语音标题 🕊\n','- **Hello 中文**\n','- **Hello 中文**\n'];
    let last,id;
    for(let n=0;n<parts.length;n++){
      id=randomUUID();
      const receipt=await send({action:'send',id,sequence:n+1,payload:parts[n],kind:n===2?'draft':'segment'});
      assert.equal(receipt.state,'RECEIVED');
      const job=await local('/external/pull',{session,...expected});
      assert.equal(job.operation,'append');assert.equal(job.delivery.deliveryId,id);
      assert.equal((await send({action:'query',id})).state,'UNKNOWN');
      const result=await append(target,expected,job.delivery,()=>true);
      assert.equal(result.state,'APPLIED');
      text+=parts[n];
      assert.equal(doc.getText(),text);
      assert.equal(doc.offsetAt(editor.selection.active),doc.getText().length);
      assert.equal(result.hash,hash(text));
      last=await local('/external/ack',{session,attemptId:job.attemptId,epoch:info.epoch,deliveryId:id,...result});
      assert.equal(last.state,'APPLIED');
      assert.deepEqual(await send({action:'query',id}),last);
      expected=snapshot(doc.getText(),doc.version);
    }
    assert.deepEqual(await send({action:'duplicate',id}),last);
    assert.equal((await local('/external/pull',{session,...expected})).delivery,null);
    assert.equal(doc.getText(),text);
    console.log('PASS actual VS Code document: three pinned-TLS deliveries, Unicode Markdown, same text twice, draft, idempotent retry');
    const undo=await send({action:'undo',receipt:last});
    assert.equal(undo.state,'UNKNOWN');
    const job=await local('/external/pull',{session,...expected});
    assert.equal(job.operation,'undo');
    const result=await inverse(target,expected,job.delivery,job.expectedAfterHash,()=>true);
    assert.equal(result.state,'APPLIED');
    text=prefix+parts[0]+parts[1];
    assert.equal(doc.getText(),text);
    assert.equal(doc.offsetAt(editor.selection.active),doc.getText().length);
    const done=await local('/external/ack',{session,attemptId:job.attemptId,epoch:info.epoch,deliveryId:id,...result});
    assert.equal(done.state,'UNDONE');
    assert.deepEqual(await send({action:'duplicateUndo',id}),done);
    assert.equal((await local('/external/pull',{session,...snapshot(doc.getText(),doc.version)})).delivery,null);
    console.log('PASS actual VS Code conditional inverse, exact prefix preserved, duplicate undo no extra effect');
    const oldSnapshot=snapshot(doc.getText(),doc.version);
    await editor.edit(b=>b.insert(doc.positionAt(doc.getText().length),'用户手改\n'));
    const edited=doc.getText();
    const denied=await append(target,oldSnapshot,{payload:'不得误输',payloadHash:hash('不得误输')},()=>true);
    assert.equal(denied.state,'NOT_APPLIED');
    assert.equal(doc.getText(),edited);
    console.log('PASS actual VS Code rejects stale document version and preserves manual edit');
  }finally{
    if(session&&connection){try{await local('/external/unbind',{session});}catch{}}
    if(doc&&!doc.isClosed){try{await doc.save();}catch{}}
    fixture.stdin.end();
    try{await withDeadline(exited,12000);}catch{fixture.kill();}
    if(temp)fs.rmSync(temp,{recursive:true,force:true});
  }
}
module.exports={run};
