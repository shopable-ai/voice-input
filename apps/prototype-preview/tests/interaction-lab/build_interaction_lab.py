"""Build a standalone, isolated Huajiuxu test lab from an existing HTML candidate.
No product file changes. All simulation controls and animation experiments live outside the phone.
"""
import argparse, base64, hashlib
from pathlib import Path

BRIDGE = r'''
// Injected by the test lab only; never shipped inside the product preview.
(()=>{
 const protocol='voice-input-lab-v1', tabs=$('tabs'), fold=$('foldTop');
 let policy='current', held=false, recording=!!active, lastError='';
 const style=document.createElement('style');style.textContent=`
 #tabs[data-lab-motion] :is(.tab,.add){transition:opacity 140ms ease!important;transition-delay:var(--lab-delay,0ms)!important;}
 #tabs[data-lab-motion][data-lab-hidden] :is(.tab,.add){opacity:0!important;pointer-events:none!important;}
 #tabs[data-lab-hidden]{pointer-events:none!important;}
 @media(prefers-reduced-motion:reduce){#tabs[data-lab-motion] :is(.tab,.add){transition:none!important;}}
 `;document.head.append(style);
 function repaint(){
  const hidden=policy!=='current'&&(recording||(policy==='focus'&&held));
  tabs.toggleAttribute('data-lab-motion',policy!=='current');tabs.toggleAttribute('data-lab-hidden',hidden);
  [...tabs.querySelectorAll('.tab,.add')].forEach((b,i)=>b.style.setProperty('--lab-delay',(Math.min(i,3)*18)+'ms'));
  // No layout/display/scroll changes; retain the existing recording lock and extend it while hidden.
  tabs.inert=!!active||hidden;for(const b of tabs.querySelectorAll('button'))b.disabled=!!active||hidden;
  if(policy==='focus'&&held&&!active){fold.setAttribute('aria-expanded','false');fold.setAttribute('aria-label','展开右侧设备');fold.title='展开右侧设备';fold.replaceChildren(icon('open'));}
 }
 const baseSync=syncDeviceLock;syncDeviceLock=function(){baseSync();const next=!!active;if(next&&!recording&&policy==='focus')held=true;recording=next;repaint();report();};
 const baseFold=fold.onclick;fold.onclick=function(e){if(active)return;if(policy==='focus'&&held){held=false;collapsed=false;renderTabs();repaint();fold.focus({preventScroll:true});report();return;}baseFold?.call(this,e);repaint();report();};
 function setPolicy(v){if(!['current','restore','focus'].includes(v)||active)return;policy=v;held=false;renderTabs();repaint();}
 const raw=()=>({...r23.capture(),profile:'raw',stages:{rules:false,ai:false,clean:false},autoApply:false,cloudConsent:false,requireAsrConfirm:false,fail:false});
 const ai=auto=>({...r23.capture(),profile:'clean',stages:{rules:true,ai:true,clean:true},aiService:{mode:'custom',url:'https://model.example.test/v1/chat/completions',model:'demo-only',auth:'none'},cloudConsent:true,autoApply:auto,requireAsrConfirm:false,fail:false});
 const utterance='嗯，我想，呃，先先把 React Native 的语音识别接上。';
 function closePanels(){if($('r23Dialog').open)$('r23Dialog').close();for(const [root,close] of [['manual','closeManual'],['scanDrawer','closeScan'],['deliverySheet','closeDelivery'],['deviceSettings','closeDevices'],['docMenu','closeDocMenu'],['settings','closeSettings']]){const node=$(root);if(node&&(root==='manual'?node.open:!node.hidden))$(close).click();}closeMenu();}
 function targetLocal(){chooseTarget(-1)}
 function targetRemote(){
  if(!devices.length)devices=[{name:'Mac A',online:true},{name:'Mac B',online:true},{name:'Windows',online:false}].map(d=>({...d,id:uid()}));
  const i=target>=0?target:Math.max(0,devices.findIndex(d=>d.online));
  chooseTarget(i);return i;
 }
 function runScenario(id){if(active)throw Error('请先松开手柄');closePanels();let s;
  switch(id){
   case 'one':targetLocal();r23.submit('plain','这是一次语音输入示例。',-1,raw());break;
   case 'normal':targetLocal();['先连接手机。','然后打开语音输入。','最后检查文稿。'].forEach((t,i)=>r23.submit('plain',t,-1,raw(),{asr:200+i*300}));break;
   case 'async':{targetLocal();r23.submit('plain','第一段：先验证手机输入。',-1,raw(),{asr:3200});r23.submit('plain','第二段：再验证电脑接收。',-1,raw(),{asr:350});break;}
   case 'live':{targetLocal();const plan=ai(true);processing=plan;r23.submit('plain',utterance,-1,plan,{asr:500,repair:6500});break;}
   case 'repairFail':{targetLocal();const plan=ai(true);processing=plan;s=r23.submit('plain','嗯，先先检查语音服务。',-1,plan,{repair:650,fail:true});if(s)r23.open(s.id);break;}
   case 'uncertain':{targetLocal();const plan=ai(true);processing=plan;s=r23.submit('plain','识别出来的是三峡，但不确定指的是哪个专业术语。',-1,plan,{repair:550});if(s)r23.open(s.id);break;}
   case 'six':targetLocal();r23.scenario();r23.open();break;
   case 'review':targetLocal();s=r23.submit('plain','嗯，把 Kubernetis 的 deployment 和 config map 写到马克当文档里。',-1,ai(false),{repair:550});if(s)r23.open(s.id);break;
   case 'auto':{targetLocal();const plan=ai(true);processing=plan;s=r23.submit('plain',utterance,-1,plan,{repair:550});if(s)r23.open(s.id);break;}
   case 'send':{const i=targetRemote();s=r23.submit('plain','模拟发送给当前电脑。',i,raw());if(s)r23.open(s.id);break;}
   case 'asrFail':targetLocal();s=r23.submit('plain','模拟识别失败',-1,raw(),{asr:400,asrFail:true});if(s)r23.open(s.id);break;
   case 'deliveryFail':{const i=targetRemote();s=r23.submit('plain','这段保留在原电脑目标。',i,raw(),{deliveryFail:true});if(s)r23.open(s.id);break;}
   case 'bfEmpty':targetLocal();s=r23.submit('plain','',-1,raw());break;
   case 'bfTimeout':targetLocal();s=r23.submit('plain','模拟超时',-1,raw(),{asr:300,asrTimeout:true});break;
   case 'bfSave':targetLocal();s=r23.submit('plain','保存失败后保留原文',-1,raw(),{localFail:true});if(s)r23.open(s.id);break;
   case 'bfUnknown':{const i=targetRemote();s=r23.submit('plain','模拟已接收，实际写入未知',i,raw(),{deliveryUnknown:true});if(s)r23.open(s.id);break;}
   case 'bfOffline':{const i=targetRemote();devices[i].online=false;renderTabs();s=r23.submit('plain','原电脑离线',i,raw());if(s)r23.open(s.id);break;}
   case 'bfConcurrent':targetLocal();r23.submit('plain','旧段失败',-1,raw(),{asr:1800,asrFail:true});r23.submit('plain','下一段成功识别',-1,raw(),{asr:300});break;
   default:throw Error('未知测试场景');
  }
 }
 function snapshot(){const states={};for(const s of r23.queue.rows)states[s.state]=(states[s.state]||0)+1;return {policy,hidden:tabs.hasAttribute('data-lab-hidden'),collapsed:!!collapsed,active:!!active,target:localSelected?'本地文稿':devices[target]?.name??'电脑直写 · 未配对',segments:r23.queue.rows.length,states,receipts:deliveries.filter(d=>d.status==='sent').length,error:lastError,feedback:feedbackEvents.slice(-20).map(({kind,segmentId,stage,evidenceLevel,soundStatus,hapticStatus})=>({kind,segmentId,stage,evidenceLevel,soundStatus,hapticStatus})),rows:r23.queue.rows.map(s=>({seq:s.seq,state:s.state,dest:s.dest.name,raw:s.rawText,suggestion:s.suggestionText,final:s.finalText,restored:!!s.restoration,reason:s.result?.reason,changes:[...(s.result?.changes||[]),...(s.result?.suggestedChanges||[])].map(c=>({from:c.from,to:c.to,reason:c.reason})),uncertain:s.result?.uncertainSpans||[]}))};}
 function report(){parent.postMessage({protocol,type:'state',data:snapshot()},'*');}
 addEventListener('message',e=>{if(e.source!==parent||!e.data||e.data.protocol!==protocol)return;try{lastError='';if(e.data.type==='policy')setPolicy(e.data.value);else if(e.data.type==='scenario')runScenario(e.data.value);else if(e.data.type==='review')r23.open();else if(e.data.type==='device'){if(active)throw Error('请先松开手柄');closePanels();targetRemote();}else return;}catch(err){lastError=String(err.message||err);}report();});
 setPolicy('current');report();setInterval(report,160);
})();
'''

R3 = (Path(__file__).parent / 'lab-r3-bridge.js').read_text(encoding='utf-8')
anchor_r3 = " setPolicy('current');report();setInterval(report,160);"
if BRIDGE.count(anchor_r3)!=1: raise ValueError('Lab bridge changed')
BRIDGE = BRIDGE.replace(anchor_r3, R3 + "\n" + anchor_r3, 1)
PAGE = (Path(__file__).parent / 'lab-shell.template.html').read_text(encoding='utf-8')


def build(source: bytes) -> bytes:
    html=source.decode('utf-8')
    anchor='mode:target<0?\'local\':\'remote\'}}};})();'
    if html.count(anchor)!=1:
        raise ValueError('Product bridge anchor changed; inspect the latest candidate, do not inject blindly.')
    html=html.replace(anchor, anchor[:-5]+BRIDGE+'\n})();',1)
    observer='changed:rows=>{save();for(const s of rows)'
    if html.count(observer)!=1: raise ValueError('Queue observation anchor changed; inspect main.')
    html=html.replace(observer,'changed:rows=>{save();globalThis.__VOICE_LAB_CHANGE__?.(rows);for(const s of rows)',1)
    csp="<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; media-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'\">"
    if html.count('<head>')!=1: raise ValueError('Product head changed')
    html=html.replace('<head>','<head>'+csp+"<script>globalThis.__VOICE_LAB_STORAGE__=(()=>{const m=new Map([['voice-gesture-demo-r2',JSON.stringify({md:'',asr:{url:'wss://asr.example.test/'},devices:[],deviceListInitialized:true})]]);return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)}})();</script>",1)
    return PAGE.replace('__PRODUCT_BASE64__',base64.b64encode(html.encode()).decode()).encode()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path);parser.add_argument('output',type=Path);a=parser.parse_args()
    original=a.source.read_bytes();a.output.parent.mkdir(parents=True,exist_ok=True);a.output.write_bytes(build(original))
    print('Product source SHA256:',hashlib.sha256(original).hexdigest());print('Lab:',a.output)
