"""Build a standalone, isolated Voice Input test lab from an existing HTML candidate.
No product file changes. All simulation controls and animation experiments live outside the phone.
"""
import argparse, base64, hashlib
from pathlib import Path

BRIDGE = r'''
// Injected by the test lab only; never shipped inside the product preview.
(()=>{
 const protocol='voice-input-lab-v1', tabs=$('tabs'), fold=$('foldTop');
 let policy='focus', held=false, recording=!!active, lastError='';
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
 const baseSync=syncDeviceLock;syncDeviceLock=function(){baseSync();const next=!!active;if(next&&!recording&&policy==='focus')held=true;recording=next;repaint();};
 const baseFold=fold.onclick;fold.onclick=function(e){if(active)return;if(policy==='focus'&&held){held=false;collapsed=false;renderTabs();repaint();fold.focus({preventScroll:true});return;}baseFold?.call(this,e);repaint();};
 function setPolicy(v){if(!['current','restore','focus'].includes(v)||active)return;policy=v;held=false;renderTabs();repaint();}
 const raw=()=>({...r23.capture(),profile:'raw',stages:{rules:false,ai:false,clean:false},autoApply:false,cloudConsent:false,requireAsrConfirm:false,fail:false});
 const ai=auto=>({...r23.capture(),profile:'clean',stages:{rules:true,ai:true,clean:true},aiService:{mode:'local',url:'http://192.168.1.100:8001/refine',model:'demo-only',auth:'none'},cloudConsent:true,autoApply:auto,requireAsrConfirm:false,fail:false});
 const utterance='嗯，我想，呃，先先把 React Native 的语音识别接上。';
 function closePanels(){if($('r23Dialog').open)$('r23Dialog').close();for(const [root,close] of [['manual','closeManual'],['scanDrawer','closeScan'],['deliverySheet','closeDelivery'],['deviceSettings','closeDevices'],['docMenu','closeDocMenu'],['serviceSheet','closeService'],['pipelineSheet','closePipeline'],['settings','closeSettings']]){const node=$(root);if(root==='manual'?node.open:!node.hidden)$(close).click();}closeMenu();}
 function targetLocal(){chooseTarget(-1)}
 function targetRemote(){const i=devices.findIndex(d=>d.online);if(i<0)throw Error('没有模拟在线设备，请重新开始');chooseTarget(i);return i;}
 function runScenario(id){if(active)throw Error('请先松开手柄');closePanels();let s;
  switch(id){
   case 'one':targetLocal();r23.submit('plain','这是一次语音输入示例。',-1,raw());break;
   case 'six':targetLocal();r23.scenario();r23.open();break;
   case 'review':targetLocal();s=r23.submit('plain',utterance,-1,ai(false),{repair:550});if(s)r23.open(s.id);break;
   case 'auto':{targetLocal();const plan=ai(true);processing=plan;s=r23.submit('plain',utterance,-1,plan,{repair:550});if(s)r23.open(s.id);break;}
   case 'send':{const i=targetRemote();s=r23.submit('plain','模拟发送给当前电脑。',i,raw());if(s)r23.open(s.id);break;}
   case 'asrFail':targetLocal();s=r23.submit('plain','模拟识别失败',-1,raw(),{asr:400,asrFail:true});if(s)r23.open(s.id);break;
   case 'deliveryFail':{const i=targetRemote();s=r23.submit('plain','这段保留在原电脑目标。',i,raw(),{deliveryFail:true});if(s)r23.open(s.id);break;}
   default:throw Error('未知测试场景');
  }
 }
 function snapshot(){const states={};for(const s of r23.queue.rows)states[s.state]=(states[s.state]||0)+1;return {policy,hidden:tabs.hasAttribute('data-lab-hidden'),active:!!active,target:target<0?'本地文稿':devices[target]?.name,segments:r23.queue.rows.length,states,receipts:deliveries.filter(d=>d.status==='sent').length,error:lastError};}
 function report(){parent.postMessage({protocol,type:'state',data:snapshot()},'*');}
 addEventListener('message',e=>{if(e.source!==parent||!e.data||e.data.protocol!==protocol)return;try{lastError='';if(e.data.type==='policy')setPolicy(e.data.value);else if(e.data.type==='scenario')runScenario(e.data.value);else if(e.data.type==='review')r23.open();else if(e.data.type==='device'){if(active)throw Error('请先松开手柄');closePanels();targetRemote();}else return;}catch(err){lastError=String(err.message||err);}report();});
 setPolicy('focus');report();setInterval(report,160);
})();
'''

PAGE = r'''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Voice Input · 独立交互测试台</title><style>
*{box-sizing:border-box}html{color-scheme:light}body{margin:0;background:#eef1f3;color:#23332e;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}button,select{font:inherit;color:inherit}button{cursor:pointer}button:focus-visible,select:focus-visible{outline:3px solid #79bfb1;outline-offset:2px}header{background:#fff;border-bottom:1px solid #dce4e1;padding:18px clamp(16px,4vw,42px);display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}h1{font-size:19px;line-height:1.3;margin:0;letter-spacing:-.4px}header p{margin:4px 0 0;color:#62756e;font-size:12px}.reset{border:1px solid #cddcd5;background:white;padding:9px 16px;border-radius:8px;min-height:42px}main{max-width:1180px;margin:auto;padding:22px;display:grid;grid-template-columns:minmax(320px,1fr) minmax(300px,420px);gap:28px;align-items:start}.preview{min-width:0}.previewHead{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px}.previewHead strong{font-size:14px}.previewHead select{border:1px solid #ccd9d3;border-radius:7px;padding:5px;background:#fff;max-width:140px}.frameWrap{display:flex;justify-content:center;overflow:auto;min-height:300px;padding:0 0 10px}iframe{display:block;border:1px solid #b7c9c1;border-radius:18px;box-shadow:0 8px 30px #273d3317;background:white;flex:none;max-width:100%}.previewNote{color:#62756e;font-size:12px;margin:8px 0;max-width:440px;margin-inline:auto}.panel{background:white;border:1px solid #dce4e1;border-radius:14px;padding:18px;min-width:0}.panel h2{font-size:16px;margin:0 0 4px}.panel h3{font-size:13px;margin:18px 0 8px}.muted{font-size:12px;color:#677970;margin:0 0 8px}.choices{display:grid;gap:5px}.choice{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border:1px solid #e2e8e4;border-radius:8px;cursor:pointer}.choice:has(input:checked){border-color:#80ad9e;background:#f0f7f3}.choice input{accent-color:#16796c;margin-top:4px}.choice strong{display:block;font-weight:650;font-size:13px}.choice small{display:block;color:#62756e;font-size:11px;margin-top:2px}.scenario{width:100%;display:grid;grid-template-columns:1fr auto;gap:10px;align-items:center;text-align:left;border:0;border-bottom:1px solid #e7ece9;background:white;padding:11px 3px;min-height:49px}.scenario:hover{background:#f5f9f7}.scenario strong{font-size:13px;display:block}.scenario small{color:#65796f;display:block;font-size:11px;margin-top:3px}.scenario .arrow{color:#287b6b;font-size:18px}.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.actions button{background:#fff;border:1px solid #d3e0d9;border-radius:7px;padding:7px 10px;min-height:36px;font-size:12px}.result{background:#f4f7f5;border-radius:9px;padding:10px 12px;margin-top:14px;font-size:12px;overflow-wrap:anywhere}.result strong{display:block;margin-bottom:5px}.result p{margin:4px 0}.result .error{color:#b0443e}.foot{margin:0 0 15px;color:#6c7c74;font-size:11px;line-height:1.5}.selected{color:#087c71}@media(max-width:760px){main{display:flex;flex-direction:column;padding:12px;gap:16px}.preview,.panel{width:100%}.frameWrap{justify-content:center}header{padding:13px 15px}.panel{padding:14px}}
</style></head><body><header><div><h1>Voice Input · 交互测试台</h1><p>独立研发工具 · 不属于正式 App · 所有识别、修复及投递均模拟</p></div><button class="reset" id="reset">重新开始</button></header><main><section class="preview"><div class="previewHead"><strong>手机产品预览</strong><select id="size" aria-label="手机视口"><option value="390x844">390 × 844</option><option value="320x480">320 × 480</option><option value="360x640">360 × 640</option><option value="430x932">430 × 932</option></select></div><div class="frameWrap"><iframe id="phone" title="Voice Input 手机预览" sandbox="allow-scripts"></iframe></div><p class="previewNote">手机内不增加测试按钮。按住中央手柄、拖动、松手进行模拟语音；右上角原设备按钮可手动展开列表。独立 iframe 不访问正常文稿与设置。</p></section><section class="panel"><h2>测试控制</h2><p class="muted">先选择设备隐藏方式，再在手机预览中真实按住手柄；也可以直接触发固定测试场景。</p><h3>01 · 电脑列表动画对比</h3><div class="choices"><label class="choice"><input type="radio" name="policy" value="focus" checked><span><strong>录音淡出，手动展开（推荐候选）</strong><small>松手后保持隐藏；原目标及顶部展开按钮保留。</small></span></label><label class="choice"><input type="radio" name="policy" value="restore"><span><strong>录音淡出，松手恢复</strong><small>每段结束恢复录音前的可见状态。</small></span></label><label class="choice"><input type="radio" name="policy" value="current"><span><strong>当前 R2.4-A：固定层级</strong><small>录音时只改变层级和可点击性，不做额外动画。</small></span></label></div><div class="actions"><button id="device">选择模拟电脑</button><button id="reviews">查看语音段</button></div><div class="result" aria-live="polite"><strong>当前模拟状态</strong><p id="target">正在载入手机预览…</p><p id="status"></p><p id="counts"></p><p id="error" class="error"></p></div><h3>02 · 原有七种测试场景</h3><div id="scenarios"></div><p class="foot" style="margin:12px 0 0">建议每个场景前点击「重新开始」，避免前一段待确认内容阻塞同一目标的后续输入。此处的测试按钮不是正式产品功能。</p></section></main><script>
const protocol='voice-input-lab-v1',phone=document.getElementById('phone'),$=id=>document.getElementById(id),payload='__PRODUCT_BASE64__';
const source=new TextDecoder().decode(Uint8Array.from(atob(payload),c=>c.charCodeAt(0)));
const cases=[['one','普通输入一段','看文字如何进入本地文稿。'],['six','连续六段 · 乱序与失败','查看后段提前完成、前段阻塞、失败审阅。'],['review','AI 修复 · 手动确认','比较口语原文与建议，选择采用或保留原文。'],['auto','AI 修复 · 自动采用','观察自动写入，然后在审阅中恢复原文。'],['send','发送至电脑','观察模拟电脑目标及送达状态。'],['asrFail','识别失败','观察失败提示、重试或跳过；不写空文稿。'],['deliveryFail','投递失败','查看保留原目标的重试操作。']];
function post(type,value){phone.contentWindow?.postMessage({protocol,type,value},'*')}
function reset(){ $('target').textContent='正在载入手机预览…';$('status').textContent='';$('counts').textContent='';$('error').textContent='';phone.srcdoc=source; }
function resize(){const [w,h]=$('size').value.split('x').map(Number);phone.style.width=w+'px';phone.style.height=h+'px';}
for(const [id,title,description] of cases){const b=document.createElement('button');b.className='scenario';b.dataset.case=id;const copy=document.createElement('span'),t=document.createElement('strong'),d=document.createElement('small'),arrow=document.createElement('span');t.textContent=title;d.textContent=description;copy.append(t,d);arrow.className='arrow';arrow.textContent='›';b.append(copy,arrow);b.onclick=()=>post('scenario',id);$('scenarios').append(b);}
for(const e of document.querySelectorAll('[name=policy]'))e.onchange=()=>post('policy',e.value);
phone.addEventListener('load',()=>post('policy',document.querySelector('[name=policy]:checked').value));
addEventListener('message',e=>{if(e.source!==phone.contentWindow||e.data?.protocol!==protocol||e.data.type!=='state')return;const s=e.data.data;if(!s)return;const names={asr:'识别中',asrConfirm:'确认识别',repair:'修复中',review:'待审阅',ready:'等待前段',sending:'发送中',sent:'已送达',local:'已写入',asrFailed:'识别失败',deliveryFailed:'投递失败',cancelled:'已取消',undone:'已撤销'};const out={target:'当前目标：'+s.target,status:(s.active?'录音中':'未录音')+' · 设备列表'+(s.hidden?'已淡出':'正常显示'),counts:'语音段 '+s.segments+' · 模拟送达 '+s.receipts+(Object.entries(s.states).length?'\n'+Object.entries(s.states).map(([k,v])=>(names[k]||k)+' '+v).join(' / '):''),error:s.error||''};for(const [id,value] of Object.entries(out))if($(id).textContent!==value)$(id).textContent=value;});
$('reset').onclick=reset;$('size').onchange=resize;$('device').onclick=()=>post('device');$('reviews').onclick=()=>post('review');resize();reset();
</script></body></html>'''


def build(source: bytes) -> bytes:
    html=source.decode('utf-8')
    anchor='mode:target<0?\'local\':\'remote\'}}};})();'
    if html.count(anchor)!=1:
        raise ValueError('Product bridge anchor changed; inspect the latest candidate, do not inject blindly.')
    html=html.replace(anchor, anchor[:-5]+BRIDGE+'\n})();',1)
    csp="<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; media-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'\">"
    if html.count('<head>')!=1: raise ValueError('Product head changed')
    html=html.replace('<head>','<head>'+csp,1)
    return PAGE.replace('__PRODUCT_BASE64__',base64.b64encode(html.encode()).decode()).encode()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path);parser.add_argument('output',type=Path);a=parser.parse_args()
    original=a.source.read_bytes();a.output.parent.mkdir(parents=True,exist_ok=True);a.output.write_bytes(build(original))
    print('Product source SHA256:',hashlib.sha256(original).hexdigest());print('Lab:',a.output)
