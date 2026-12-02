/* R2.4 UI only: retain original gestures, queue, validation and persistence. */
function installR24(){
 const shell=$('shell'),top=shell.querySelector('header'),menu=$('menu');
 const button=(text,id,fn,cls='')=>{const b=el('button',text,cls);b.type='button';if(id)b.id=id;b.onclick=fn;return b;};
 const size=()=>{const v=window.visualViewport;document.documentElement.style.setProperty('--r24-vh',Math.max(1,Math.floor(v?.height||innerHeight))+'px');document.documentElement.style.setProperty('--r24-top',Math.max(0,Math.floor(v?.offsetTop||0))+'px');document.documentElement.style.setProperty('--r24-vw',Math.max(1,Math.floor(v?.width||innerWidth))+'px');document.documentElement.style.setProperty('--r24-left',Math.max(0,Math.floor(v?.offsetLeft||0))+'px');};size();window.addEventListener('resize',size);visualViewport?.addEventListener('resize',size);visualViewport?.addEventListener('scroll',size);
 const setText=(id,t)=>{$(id).textContent=t;};
 const oldRender=renderDoc;renderDoc=function(){oldRender();if(!md.trim()&&!editing){const empty=el('div','','r24-empty');empty.append(el('strong','开始一段语音'),el('span','松手后，文字会出现在这里。'));$('textView').replaceChildren(empty);}};
 // Direct settings + one clearly labeled preview entry; lower-frequency tools remain available in More.
 for(const id of ['edit','copy','full','foldTop']){const n=$(id);menu.append(n);n.addEventListener('click',()=>closeMenu());}top.querySelector('.doc-tools')?.remove();
 const gear=button('', 'r24Settings',()=>{if(!active)$('openSettings').click();});gear.setAttribute('aria-label','设置');gear.title='设置';gear.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/><path d="M10 2h4l.6 2.5 2 .9 2.3-1.2 2.8 2.8-1.2 2.3.9 2L24 11v2l-2.6.6-.9 2 1.2 2.3-2.8 2.8-2.3-1.2-2 .9L14 23h-4l-.6-2.6-2-.9-2.3 1.2-2.8-2.8 1.2-2.3-.9-2L0 13v-2l2.6-.6.9-2-1.2-2.3 2.8-2.8 2.3 1.2 2-.9z" transform="translate(1.6 1.6) scale(.86)"/></svg>' ;
 const demo=button(r24Demo?'示例选项':'体验示例','r24Demo',()=>{if(!active)(r24Demo?openExamples():openDemo());});top.insertBefore(demo,$('more'));top.insertBefore(gear,$('more'));
 document.querySelector('.voice-preview-hint').textContent='按住说话 · 拖动选格式 · 松手完成';
 $('r23Menu').textContent='语音段与修复';$('openSettings').hidden=true;
 const modals=['settings','serviceSheet','pipelineSheet','deviceSettings','scanDrawer','docMenu','deliverySheet'];
 const footIds={settings:['done'],serviceSheet:['checkService','saveService'],pipelineSheet:['savePipeline'],scanDrawer:['manualConnect'],manual:['apply']};
 const frames={};
 function frame(id){const root=$(id),sheet=root.querySelector('.sheet'),head=sheet.querySelector('.sheet-head');const body=el('div','','r24-body'),foot=el('div','','r24-foot');body.tabIndex=-1;
  const fs=(footIds[id]||[]).map($).filter(Boolean);for(const n of fs)foot.append(n);for(const n of [...sheet.children])if(n!==head)body.append(n);sheet.replaceChildren(head,body,foot);if(id!=='manual'){sheet.setAttribute('role','dialog');sheet.setAttribute('aria-modal','true');sheet.setAttribute('aria-label',head.querySelector('strong').textContent);}frames[id]={root,sheet,head,body,foot};return frames[id];}
 for(const id of [...modals,'manual'])frame(id);
 const settings=frames.settings,pipe=frames.pipelineSheet,nav=el('div','','r24-list'),gesture=el('section','','r24-setting-group'),advanced=el('section','','r24-setting-group');
 const oldSettingsOpen=$('openSettings').onclick,oldSettingsClose=$('done').onclick;let settingsView='home',deviceParent=false,manualParent=false;
 const homeTitle=el('div','偏好设置','r24-group-title');settings.body.append(nav,gesture,advanced);
 function settingView(view){settingsView=view;homeTitle.hidden=nav.hidden=view!=='home';gesture.hidden=view!=='gesture';advanced.hidden=view!=='advanced';settings.head.querySelector('strong').textContent=({home:'设置',gesture:'手势与反馈',advanced:'高级设置'})[view];settingsBack.hidden=view==='home';settings.body.scrollTop=0;}
 const settingsBack=button('‹','r24SettingsBack',()=>settingView('home'),'r24-back');settingsBack.setAttribute('aria-label','返回设置');settings.head.prepend(settingsBack);
 const group=(node,ids)=>ids.forEach(id=>{const n=$(id);if(n)node.append(n.closest('label.check')||n.closest('.field')||n);});
 const gHelp=settings.body.querySelector('.gesture-help'),gRow=$('testNear').parentElement;group(gesture,['guideToggle','soundToggle','hapticToggle','hapticStyle']);gesture.append(gRow,gHelp);const gesturesNote=el('p','短震近档，长震或双震远档。浏览器震动仅为模拟反馈。','note');gesture.append(gesturesNote);
 const demoDetails=settings.body.querySelector('.demo-details');advanced.append($('openManual'),demoDetails);if(!devMode)demoDetails.hidden=true;
 if(!devMode){$('simulateSilence').hidden=true;const n=$('simulateSilence').nextElementSibling;if(n)n.hidden=true;}
 const entry=(id,symbol,title,subtitle,fn)=>{const b=$(id)||button('',id,fn);b.className='r24-link';b.onclick=fn;const a=el('span','','r24-symbol'),label=el('span',title,'r24-label');const paths={声:'<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/>',AI:'<path d="m12 2 2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6L12 2Z"/>',词:'<path d="M4 5a2 2 0 0 1 2-2h14v18H6a2 2 0 0 1-2-2V5Zm0 12h16M8 7h8m-8 4h5"/>',"↔":'<path d="M4 12h16m-12-4-4 4 4 4m8-8 4 4-4 4"/><circle cx="12" cy="12" r="2"/>',"⌘":'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4m-5 0h10"/>',"···":'<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2" fill="#e5f0e9"/><circle cx="16" cy="12" r="2" fill="#e5f0e9"/><circle cx="10" cy="18" r="2" fill="#e5f0e9"/>'};a.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[symbol]+'</svg>';if(subtitle instanceof Node)label.append(subtitle);else label.append(el('small',subtitle));b.replaceChildren(a,label,el('span','›','r24-chevron'));nav.append(b);return b;};
 const serviceSummary=$('serviceSummary'),pipelineSummary=$('pipelineSummary');serviceSummary.className='';pipelineSummary.className='';
 entry('openService','声','语音识别',serviceSummary,()=>{if(!active)openService();});entry('openPipeline','AI','AI 文本修复',pipelineSummary,()=>openPipe('ai'));
 entry('r24Lex','词','个人词库与专业领域','术语、上下文',()=>openPipe('lex'));
 entry('r24Gesture','↔','手势与反馈','方向提示、声音、震动',()=>settingView('gesture'));
 entry('r24Devices','⌘','电脑连接','发现、配对、管理',()=>{deviceParent=true;oldSettingsClose();openDevices();});
 entry('r24Advanced','···','高级设置','手动格式及诊断',()=>settingView('advanced'));
 settings.body.replaceChildren(homeTitle,nav,gesture,advanced);
 $('openSettings').onclick=()=>{oldSettingsOpen();settingView('home');};$('done').textContent='保存并关闭';
 const backToSettings=()=>{$('openSettings').click();};
 const back=(id,fn)=>{const b=button('‹','r24Back-'+id,fn,'r24-back');b.setAttribute('aria-label','返回上一级');frames[id].head.prepend(b);return b;};
 const closeService=$('closeService').onclick,closePipeline=$('closePipeline').onclick,closeDevices=$('closeDevices').onclick,closeScan=$('closeScan').onclick;
 back('serviceSheet',()=>{closeService();backToSettings();});back('pipelineSheet',()=>{closePipeline();backToSettings();});
 const db=back('deviceSettings',()=>{closeDevices();deviceParent=false;backToSettings();});db.hidden=true;
 const sb=back('scanDrawer',()=>{closeScan();});$('closeScan').onclick=()=>{closeScan();closeDevices();deviceParent=false;};
 $('closeDevices').onclick=()=>{closeDevices();deviceParent=false;};
 const originalOpenDevices=openDevices;openDevices=function(){originalOpenDevices();db.hidden=!deviceParent;};$('openDevices').onclick=()=>{deviceParent=false;openDevices();};
 // Existing save handlers still validate; after a valid save, return to parent.
 for(const [id,root] of [['saveService','serviceSheet'],['savePipeline','pipelineSheet']]){const alert=el('div','','r24-validation');alert.setAttribute('role','alert');alert.hidden=true;frames[root].foot.prepend(alert);const old=$(id).onclick;$(id).onclick=e=>{old.call($(id),e);if($(root).hidden){alert.hidden=true;backToSettings();}else{const error=root==='serviceSheet'?$('asrStatus').textContent:$('resultChanges').textContent;alert.textContent=error||'请检查配置';alert.hidden=false;}};}
 $('saveService').textContent='保存并返回';$('savePipeline').textContent='保存并返回';
 const oldManual=$('openManual').onclick;$('openManual').onclick=e=>{manualParent=true;oldManual.call($('openManual'),e);};const oldManualClose=$('closeManual').onclick;const mb=back('manual',()=>{oldManualClose();if(manualParent){manualParent=false;backToSettings();settingView('advanced');}});mb.hidden=false;$('closeManual').onclick=()=>{manualParent=false;oldManualClose();};
 const deliveryBack=back('deliverySheet',()=>{$('closeDelivery').click();$('openDocMenu').click();});const originalDelivery=openDelivery;openDelivery=function(showDraft=false,dev=false){originalDelivery(showDraft,dev);deliveryBack.hidden=!showDraft;};
 // AI: common options first; technical phases and diagnostics behind disclosure.
 const profile=pipe.body.querySelector('.profile-row'),stageList=pipe.body.querySelector('.stage-list'),switches=el('div','','r24-switches r24-ai-only');pipe.body.append(switches);
 const fields=[['stageRules','自动纠正专业术语'],['stageAi','AI 修复口误与误识别'],['stageClean','清理语气词和重复表达']];
 for(const [id,t] of fields){const l=$(id).closest('label');l.querySelector('.stage-copy strong').textContent=t;switches.append(l);}
 function details(title,...nodes){const d=el('details','');d.append(el('summary',title),...nodes.filter(Boolean));return d;}
 const rulePanel=$('rulePanel'),lexWrap=el('div','','r24-lex-only'),aiWrap=el('div','','r24-ai-only'),lexEnable=button('','r24LexEnable',()=>{$('stageRules').checked=!$('stageRules').checked;$('stageRules').dispatchEvent(new Event('change'));});lexEnable.className='secondary wide';
 pipe.body.append(lexWrap,aiWrap);const contextLabel=pipe.body.querySelector('label[for=processContext]'),promptLabel=pipe.body.querySelector('label[for=extraPrompt]');const context=$('processContext'),prompt=$('extraPrompt');
 const contextFields=el('div','');contextFields.append(contextLabel,context,promptLabel,prompt);const lexContext=el('div','');lexWrap.append(lexEnable,rulePanel,lexContext);
 const aiPanel=$('aiPanel');const consent=$('cloudConsent').closest('label'),auto=$('autoApply').closest('label');consent.lastChild.textContent=' 允许向所选模型服务发送文本';auto.lastChild.textContent=' 修复后自动采用（关闭则由我确认）';
 const model=$('aiServiceConfig'),compiled=$('compiledPrompt').parentElement,consentNote=$('aiConsentNote');const tech=details('处理流程与技术信息',stageList,pipe.body.querySelector('.pipeline-metrics'),$('pipelineFlow'),compiled);tech.classList.add('r24-ai-only');
 const advancedAI=details('模型连接与高级设置',model,consentNote,contextFields);aiPanel.replaceChildren(consent,auto,advancedAI,$('simulateFailure').closest('label'));
 const trial=details('高级 · 处理试运行',...[$('testScenario').previousElementSibling,$('testScenario'),$('testInput').previousElementSibling,$('testInput'),$('tryPipeline'),$('processResult'),$('lastProcess')]);trial.classList.add('r24-ai-only');
 profile.querySelector('label').textContent='修复方式';const opts=$('processProfile').options;['原样输入','仅纠正个人词库','AI 修复口误','AI 修复 + 清理口语','自定义'].forEach((t,i)=>opts[i].textContent=t);
 aiWrap.append(profile,switches,aiPanel,tech,trial);pipe.body.replaceChildren(aiWrap,lexWrap);const updateOld=updatePipeline;updatePipeline=function(){updateOld();const lex=pipe.root.dataset.r24Mode==='lex';rulePanel.hidden=!lex;lexEnable.textContent=$('stageRules').checked?'停用个人词库纠错':'启用个人词库纠错';};
 function openPipe(mode){pipe.root.dataset.r24Mode=mode;pipe.head.querySelector('strong').textContent=mode==='lex'?'个人词库与专业领域':'AI 文本修复';if(mode==='lex')lexContext.append(contextFields);else advancedAI.append(contextFields);openPipeline();updatePipeline();}
 // Keep normal settings and demo data separate. The iframe has a fresh opaque origin, no actual settings/receipts.
 let demoDialog=null,iframe=null;
 function openDemo(){if(!r24Source)return;if(!demoDialog){demoDialog=el('dialog','','r24-demo-dialog');demoDialog.setAttribute('aria-label','独立体验示例');const head=el('div','','r24-demo-head');head.append(el('strong','独立体验'),button('重新开始','r24Restart',()=>loadDemo()),button('退出体验','r24Exit',()=>demoDialog.close()));iframe=el('iframe','');iframe.title='独立模拟语音输入';iframe.setAttribute('sandbox','allow-scripts');demoDialog.append(head,iframe);document.body.append(demoDialog);demoDialog.addEventListener('close',()=>{iframe.srcdoc='';demo.focus({preventScroll:true});});}demoDialog.showModal();loadDemo();}
 function loadDemo(){iframe.srcdoc=r24Source.replace('<head>','<head><scr'+'ipt>globalThis.__VOICE_R24_DEMO__=true</scr'+'ipt>');}
 let examples;
 function openExamples(){if(!examples){examples=el('div','','settings');examples.id='r24Examples';const sheet=el('div','','sheet'),head=el('div','','sheet-head');const x=button('×','r24CloseExamples',()=>examples.hidden=true);x.setAttribute('aria-label','关闭示例选项');head.append(el('strong','选择体验示例'),x);sheet.append(head);examples.append(sheet);shell.append(examples);const f=frame('r24Examples');const list=el('div','','r24-list');f.body.append(el('p','独立模拟，不修改正常文稿、设备或设置。','note'),list);
  const add=(id,title,sub,fn)=>{const b=button('',id,()=>{examples.hidden=true;fn();},'r24-link');const label=el('span',title,'r24-label');label.append(el('small',sub));b.append(label,el('span','›','r24-chevron'));list.append(b);};
  const raw=()=>({...r23.capture(),profile:'raw',stages:{rules:false,ai:false,clean:false},autoApply:false,cloudConsent:false,requireAsrConfirm:false});
  const plan=(auto=false)=>{const p={...r23.capture(),profile:'clean',stages:{rules:true,ai:true,clean:true},aiService:{mode:'local',url:'http://192.168.1.100:8001/refine',model:'demo-only',auth:'none'},cloudConsent:true,autoApply:auto,requireAsrConfirm:false,fail:false};processing=p;return p;};
  const sampleText='嗯，我想，呃，先先把 React Native 的语音识别接上。';
  add('r24One','输入一段','立即体验从语音到文稿',()=>{chooseTarget(-1);r23.submit('plain','这是一次语音输入示例。',-1,raw());});
  add('r24Six','连续六段','继续输入，不等待上一段',()=>{chooseTarget(-1);r23.scenario();r23.open();});
  add('r24Review','AI 修复 · 手动确认','比较修改内容，采用或保留原文',()=>{chooseTarget(-1);const s=r23.submit('plain',sampleText,-1,plan(false),{repair:250});if(s)r23.open(s.id);});
  add('r24Auto','AI 修复 · 自动采用','自动写入后，可恢复原文',()=>{chooseTarget(-1);const s=r23.submit('plain',sampleText,-1,plan(true),{repair:250});if(s)r23.open(s.id);});
  add('r24Send','电脑发送','向模拟电脑发送，不连接网络',()=>{chooseTarget(0);const s=r23.submit('plain','模拟发送给 Mac A。',0,raw());if(s)r23.open(s.id);});
  add('r24AsrFail','识别失败','失败不会产生空文稿',()=>{chooseTarget(-1);const s=r23.submit('plain','模拟识别失败',-1,raw(),{asr:200,asrFail:true});if(s)r23.open(s.id);});
  add('r24DeliveryFail','投递失败','保留原目标，可重试',()=>{chooseTarget(0);const s=r23.submit('plain','这段保留在原电脑目标。',0,raw(),{deliveryFail:true});if(s)r23.open(s.id);});
 }examples.hidden=false;frames.r24Examples.body.scrollTop=0;reconcile();}
 // Give every open sheet a separate scroll root, focus scope and a visible close control.
 let last=null,trigger=null;
 const activeSheet=()=>[...Object.values(frames)].reverse().find(f=>f.root.id!=='manual'&&!f.root.hidden&&getComputedStyle(f.root).visibility!=='hidden');
 const focusable=root=>[...root.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,[tabindex="0"]')].filter(n=>n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden');
 function reconcile(){const f=activeSheet();top.inert=!!f;$('work').inert=!!f;menu.inert=!!f;for(const x of Object.values(frames))if(x.root.id!=='manual')x.sheet.inert=!!f&&x!==f;if(f!==last){if(f){if(!last)trigger=document.activeElement;f.body.scrollTop=0;const a=f.foot.querySelector('.r24-validation');if(a)a.hidden=true;f.head.querySelector('button:not([hidden]):last-child')?.focus({preventScroll:true});}else if(last){(trigger?.isConnected&&!trigger.closest('[hidden]')?trigger:gear).focus({preventScroll:true});}last=f;}}
 new MutationObserver(reconcile).observe(shell,{subtree:true,attributes:true,attributeFilter:['hidden']});
 document.addEventListener('keydown',e=>{if(e.key!=='Tab')return;const f=activeSheet();if(!f||document.querySelector('dialog[open]'))return;const a=focusable(f.sheet);if(!a.length)return;if(e.shiftKey&&document.activeElement===a[0]){e.preventDefault();a.at(-1).focus();}else if(!e.shiftKey&&document.activeElement===a.at(-1)){e.preventDefault();a[0].focus();}});
 if(r24Demo)openExamples();
}
