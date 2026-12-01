'use strict';
const vscode=require('vscode');
const {randomUUID}=require('node:crypto');
const {snapshot,same,append,inverse}=require('./core.cjs');
let binding=null,timer=null,bar=null,bindingInProgress=false;
function endpoint(value){
  const u=new URL(value),token=u.hash.slice(1);
  if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.pathname!=='/'||u.username||u.password||u.search||! /^[A-Za-z0-9_-]{43}$/.test(token))throw Error('invalid-local-management-url');
  return {origin:u.origin,token};
}
async function request(connection,path,data){
  const res=await fetch(connection.origin+path,{method:data===undefined?'GET':'POST',redirect:'error',headers:{Authorization:'Bearer '+connection.token,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(2500)});
  const value=await res.json();
  if(!res.ok)throw Error('receiver-rejected');
  return value;
}
function activeEditor(editor){
  return editor&&vscode.window.state.focused&&vscode.window.activeTextEditor===editor&&!editor.document.isClosed&&
    editor.document.uri.scheme==='file'&&editor.document.eol===vscode.EndOfLine.LF&&editor.selections.length===1&&
    editor.selection.isEmpty&&editor.document.offsetAt(editor.selection.active)===editor.document.getText().length;
}
function adapter(editor){
  const doc=editor.document;
  function proof(){return !doc.isClosed&&editor.document===doc?{text:doc.getText(),revision:doc.version}:null;}
  function read(){return activeEditor(editor)?proof():null;}
  return {read,readProof:proof,valid:b=>{const now=read();return !!now&&now.text===b.text&&now.revision===b.revision;},
    insert:(before,payload,authorized)=>edit(before,authorized,b=>b.insert(doc.positionAt(before.text.length),payload)),
    remove:(before,start,authorized)=>edit(before,authorized,b=>b.delete(new vscode.Range(doc.positionAt(start),doc.positionAt(before.text.length))))};
  async function edit(before,authorized,build){
    if(!authorized()||!activeEditor(editor))return false;
    const ok=await editor.edit(builder=>{
      if(!authorized()||!activeEditor(editor)||doc.version!==before.revision||doc.getText()!==before.text)throw Error('editor-changed');
      build(builder);
    },{undoStopBefore:true,undoStopAfter:true});
    // Explicitly keep the insertion caret at EOF only while consent is still live.
    // A user-driven selection/focus event cancels the binding before this step.
    if(ok&&authorized()&&vscode.window.state.focused&&vscode.window.activeTextEditor===editor&&editor.document===doc&&!doc.isClosed&&doc.version===before.revision+1&&editor.selections.length===1&&editor.selection.isEmpty){
      const end=doc.positionAt(doc.getText().length);
      editor.selection=new vscode.Selection(end,end);
    }
    return ok;
  }
}
async function stop(reason='已解除绑定'){
  const b=binding;binding=null;if(timer){clearTimeout(timer);timer=null;}if(bar)bar.text='$(circle-slash) Voice Input: '+reason;
  if(b){try{await request(b.connection,'/external/unbind',{session:b.session});}catch{}}
}
async function tick(b){
  if(binding!==b)return;
  try{
    const now=b.target.read();
    if(!now||!same(snapshot(now.text,now.revision),b.expected)){await stop('目标或版本变化');return;}
    const {delivery,attemptId,operation,expectedAfterHash}=await request(b.connection,'/external/pull',{session:b.session,...b.expected});
    if(delivery){
      if(delivery.pairingEpoch!==b.epoch||delivery.senderId!==b.sender||delivery.targetDeviceId!==b.device||!['segment','draft'].includes(delivery.kind)||delivery.version!==1||delivery.formatVersion!==1||!['append','undo'].includes(operation)||typeof attemptId!=='string'){await stop('身份不匹配');return;}
      b.editing=true;
      let result;
      try{result=operation==='undo'?await inverse(b.target,b.expected,delivery,expectedAfterHash,()=>binding===b):await append(b.target,b.expected,delivery,()=>binding===b);}
      finally{b.editing=false;}
      const ack=await request(b.connection,'/external/ack',{session:b.session,attemptId,epoch:b.epoch,deliveryId:delivery.deliveryId,...result});
      if(binding!==b)return;
      if(result.state!=='APPLIED'||ack.state!==(operation==='undo'?'UNDONE':'APPLIED')||ack.deliveryId!==delivery.deliveryId){await stop('未证明应用');return;}
      b.expected={hash:result.hash,length:result.length,revision:result.revision};
      if(bar)bar.text='$(check) Voice Input: '+(operation==='undo'?'已撤销':'已输入');
    }
  }catch{if(binding===b)await stop('连接或效果待确认');return;}
  if(binding===b)timer=setTimeout(()=>void tick(b),350);
}
async function bind(){
  if(bindingInProgress)return;
  bindingInProgress=true;
  try{
    await stop();
    const value=await vscode.window.showInputBox({prompt:'输入接收器终端显示的 VS Code adapter URL（不保存）',password:true,ignoreFocusOut:true});
    if(!value)return;
    const connection=endpoint(value),state=await request(connection,'/external/state');
    if(state.paused||!Array.isArray(state.peers)||!state.peers.length){vscode.window.showWarningMessage('先在接收器管理页启用接收并批准手机。');return;}
    const peer=await vscode.window.showQuickPick(state.peers.map(p=>({label:p.name,description:p.senderId.slice(0,8),peer:p})),{placeHolder:'选择已经授权的手机'});
    if(!peer)return;
    const editor=vscode.window.activeTextEditor;
    if(!editor||editor.document.uri.scheme!=='file'||editor.document.eol!==vscode.EndOfLine.LF){vscode.window.showWarningMessage('请先打开本地 LF 文本文件，将光标放到末尾。');return;}
    const choice=await vscode.window.showWarningMessage('允许此手机向当前文件末尾连续追加文字，并按精确版本撤销最后一个已证明语音段？\n'+editor.document.uri.fsPath,{modal:true},'允许');
    if(choice!=='允许'||!activeEditor(editor))return;
    const target=adapter(editor),before=target.read();
    if(!before)return;
    const expected=snapshot(before.text,before.revision);
    const response=await request(connection,'/external/bind',{epoch:peer.peer.epoch,documentId:randomUUID(),allowUndo:true,...expected});
    if(!target.valid(before)){await request(connection,'/external/unbind',{session:response.session});return;}
    binding={connection,target,editor,epoch:peer.peer.epoch,sender:peer.peer.senderId,device:state.deviceId,session:response.session,expected};
    if(bar)bar.text='$(radio-tower) Voice Input: 已绑定';
    void tick(binding);
  }catch{vscode.window.showWarningMessage('Voice Input 未绑定：请检查本地接收器、授权及待确认效果。');}
  finally{bindingInProgress=false;}
}
function activate(context){
  bar=vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right,50);bar.command='voiceInput.unbind';bar.text='$(circle-slash) Voice Input: 未绑定';bar.show();
  context.subscriptions.push(bar,vscode.commands.registerCommand('voiceInput.bind',bind),vscode.commands.registerCommand('voiceInput.unbind',()=>stop()),
    vscode.window.onDidChangeActiveTextEditor(e=>{if(binding&&binding.editor!==e)void stop('目标变化');}),
    vscode.window.onDidChangeWindowState(e=>{if(binding&&!e.focused)void stop('失去焦点');}),
    vscode.window.onDidChangeTextEditorSelection(e=>{if(binding&&binding.editor===e.textEditor&&(e.kind===vscode.TextEditorSelectionChangeKind.Keyboard||e.kind===vscode.TextEditorSelectionChangeKind.Mouse))void stop('用户移动选择');}),
    vscode.workspace.onDidChangeTextDocument(e=>{if(binding&&!binding.editing&&binding.editor.document===e.document&&e.contentChanges.length)void stop('用户修改文档');}));
}
function deactivate(){return stop();}
module.exports={activate,deactivate,adapter};
