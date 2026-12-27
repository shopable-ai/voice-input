/* Synthetic audio/pose timings. This page has no microphone, storage or transport. */
const InRecording = (() => {
  const A = '把这里设为书房电脑的方向', B = '把这里设为工作电脑的方向', G = '把这里设为这台电脑的方向';
  const base = {start:100, stop:1550, sealed:1590, finalAt:1840, speech:[450,1300],
    poses:[{start:420,end:1340,delivered:1360,quality:true,aim:'A',attempt:1}],
    attempt:1, finalAttempt:1, complete:true, uncertainty:10, route:'offline', lane:'A', hand:'松手',
    partials:[{t:750,text:'把这里设为',fromStart:true}], raw:A, spoken:A, intent:'设置'};
  const rows = [];
  function add(id,label,expected,patch={}){ rows.push({id,label,expected,...base,...patch}); }
  function dict(id,label,raw,patch={}){add(id,label,'正文',{raw,spoken:raw,intent:'正文',...patch});}
  dict('note','正常听写','窗边有风',{partials:[]});
  dict('start','通用早期信号','开始设置',{partials:[{t:550,text:'开始',fromStart:true}]});
  dict('meeting','日常句首','开始设置明天的会议提醒');
  dict('mention','句中提及','我今天开始设置电脑');
  dict('quote','完整转述','他说「'+A+'」。');
  dict('negative','否定保留','不要'+A);
  dict('revision','仅「开始」被回改','开会时间是三点',{partials:[{t:550,text:'开始',fromStart:true},{t:960,text:'开会时间',fromStart:true}]});
  dict('middle-window','滑窗假句首','窗边有风，我们去开会',{partials:[{t:750,text:'把这里设为',fromStart:false}]});
  dict('format','转手仍走开录目标','红花',{lane:'原光标 A',format:'双换行',hand:'点停止',partials:[]});
  add('good','按住·同段完成','暂记');
  add('tap','点按·只取说话时','暂记',{raw:A+'。',hand:'点停止',poses:[...base.poses,{start:1560,end:1800,delivered:1810,quality:true,aim:'桌面',attempt:1}]});
  add('generic','无别名也能留方向','暂记',{raw:G,spoken:G});
  add('no-partial','没有局部字幕','暂记',{partials:[]});
  add('late-partial','前缀迟到','暂记',{partials:[{t:1470,text:'把这里设为',fromStart:true}]});
  add('rewrite-final','局部撤回，最终完整','暂记',{partials:[{t:550,text:'把这里设为',fromStart:true},{t:960,text:'帮我',fromStart:true}]});
  add('late-final','网络样式终稿延后','暂记',{finalAt:4100,partials:[]});
  add('other-machine','A 被听成合法 B','暂记',{raw:B});
  add('literal','听写完整口令','暂记',{intent:'正文'});
  add('bystander','旁人说出同文','暂记',{intent:'旁人'});
  add('lost-negative','否定被漏掉','暂记',{spoken:'不要'+A,intent:'正文'});
  add('typo','词尾转错','待判',{raw:'把这里设为书房电脑的方像'});
  add('truncated','命令前缀残句','待判',{raw:'把这里设为'});
  add('unknown-name','近音别名','待判',{raw:'把这里设为书荒电脑的方向'});
  add('duplicate-name','同名异址，待独立核对','待判',{duplicate:true});
  add('digits','数字进了别名槽','待判',{raw:'把这里设为3电脑的方向'});
  add('extra','说完又改口','待判',{raw:A+'，等等，换右边'});
  add('lost-head','句首丢失，尾部仍可疑','待判',{raw:'书房电脑的方向',partials:[]});
  add('lost-all','全部特征丢失，纯语音反例','正文',{raw:'书房电脑',partials:[]});
  dict('same-ordinary','与误识设置同观测的普通听写','书房电脑',{partials:[]});
  add('protected','同一误识，已标记只设置本段','待判',{raw:'书房电脑',partials:[],lockAt:1400});
  add('no-lane','日常拒选后合格仅可设置','暂记',{lane:null,setupOnly:true});
  add('no-lane-normal','仅可设置时说正文','待判',{lane:null,setupOnly:true,raw:'窗边有风',spoken:'窗边有风',intent:'正文'});
  add('blocked','开录检查里松手','撤销',{stop:90});
  add('cross','说话中跨台','待判',{poses:[{start:420,end:900,quality:true,delivered:920,aim:'A',attempt:1},{start:901,end:1340,quality:true,delivered:1360,aim:'B',attempt:1}]});
  add('early-misses-cross','前缀前已转过一台','待判',{poses:[{start:420,end:610,quality:true,delivered:630,aim:'A',attempt:1},{start:660,end:1340,quality:true,delivered:1360,aim:'B',attempt:1}]});
  add('after','只剩停录后方向','待判',{poses:[{start:1580,end:1820,delivered:1830,quality:true,aim:'B',attempt:1}]});
  add('missing','缺少可靠传感器','待判',{poses:[]});
  add('gap','方向覆盖掉帧','待判',{poses:[{...base.poses[0],quality:false}]});
  add('delayed-tail','已知截止前尾帧晚到','暂记',{poses:[{...base.poses[0],delivered:1580}]});
  add('late-tail','尾帧在封口之后到','待判',{poses:[{...base.poses[0],delivered:1650}]});
  add('late-speech','新起声跨停止边界','待判',{speech:[450,1560]});
  add('clock','时间误差跨边界','待判',{uncertainty:260});
  add('repeat-tail','重复及乱序方向聚合','待判',{poses:[...base.poses,{...base.poses[0],delivered:1350}]});
  add('stale-pose','旧段姿态','待判',{poses:[{...base.poses[0],attempt:0}]});
  add('stale-final','上一段终稿','撤销',{finalAttempt:0});
  add('cancel','上滑取消','撤销',{cancelled:true});
  add('background','后台取消','撤销',{cancelled:true});
  add('invalidated','权限或版本失效','撤销',{valid:false});
  add('incomplete','封口缺帧','撤销',{complete:false});
  add('no-final','未取得终稿','撤销',{raw:'',finalAt:7000});
  add('long','超出候选姿态上限','待判',{speech:[450,8600],stop:8800,sealed:8900,finalAt:9500});
  add('wss','在线 WSS 只听写','正文',{route:'wss'});
  add('http','在线 HTTPS 只听写','正文',{route:'https',partials:[]});
  const exact = new Map([[A,'书房电脑'],[B,'工作电脑'],[G,'未提名']]);
  function command(text) { return exact.get(text.trim().replace(/。$/u,'')); }
  function hasClue(text) { return /^(?:把这里设为|把这里设)/u.test(text) || /电脑的方/u.test(text); }
  function verifiedPose(c, method){
    let [a,b]=c.speech;
    const e=c.uncertainty;
    if(a-e<c.start || b+e>=c.stop || b+e-c.start>8000 || b-a<160)return null;
    let poses=c.poses.filter(p=>p.attempt===c.attempt && p.start>=c.start && p.end+e<c.stop && p.delivered<=c.sealed);
    if (method==='signal') {
      const hint=c.partials.find(p=>p.fromStart && /^(开始|把这里设)/u.test(p.text));
      if(!hint)return null;
      // The early-trigger alternative has no record of motion before the hint.
      a=Math.max(a,hint.t+e);
      if(b-a<160)return null;
    }
    for(let i=1;i<poses.length;i++) if(poses[i].start<=poses[i-1].start || poses[i].delivered<=poses[i-1].delivered)return null;
    return poses.find(p=>p.quality && p.start<=a-e && p.end>=b+e)?.aim ?? null;
  }
  function evaluate(c, mode='buffer'){
    const empty={writes:0,sends:0,legacyPreview:0,audioUpload:0,settings:0,enable:0,auth:0};
    const outcome=(kind, reason, more={})=>({kind,reason,...empty,...more});
    if(c.cancelled || c.valid===false || c.stop<=c.start || c.finalAttempt!==c.attempt)return outcome('撤销','取消、未开麦、失效或旧终稿');
    if(mode==='old'&&c.setupOnly)return outcome('撤销','历史首页在正常去向受阻时不开麦');
    const online=c.route!=='offline';
    const audioUpload=online?1:0; // Simulated route effect, never an actual request.
    if(!c.complete || !c.raw.trim() || c.sealed<c.stop || c.finalAt<c.sealed || c.finalAt>c.sealed+5000)return outcome('撤销','封口或终稿证据不全',{audioUpload});
    const protectedTake=mode!=='old' && (c.setupOnly || (c.lockAt>=c.start && c.lockAt<c.stop));
    const body=()=>c.lane&&!protectedTake?outcome('正文','沿开录时原目标',{writes:1,sends:c.lane==='本地'?0:1,audioUpload,payload:c.raw,target:c.lane,format:c.format??'原格式'}):outcome('待判','本段没有正文写权限',{audioUpload});
    if(mode==='old' || online)return body();
    const text=c.raw.trim(), label=command(text);
    if(label&&!c.duplicate){const aim=verifiedPose(c,mode);return aim?outcome('暂记','只有当前段的中心',{aim,label}):outcome('待判','缺少可归属的方向');}
    if(/^(不要|他说「|请记录[「：])/u.test(text))return body();
    const last=c.partials.filter(p=>p.fromStart).at(-1);
    if(hasClue(text) || (last&&/^把这里设/u.test(last.text)&&text.length<7))return outcome('待判','候选不完整、回改或有歧义');
    return body();
  }
  function recover(result, action, sameVersion){
    const eligible=['暂记','待判'].includes(result.kind);
    return {writes:Number(eligible && action==='save-local' && sameVersion),sends:0,settings:0,discardTentative:eligible && ['copy','save-local','discard'].includes(action)};
  }
  function protectedEntry(c){
    const armed=c.route==='offline' && c.armConfirmed===true && c.armAt<c.start && c.armAttempt===c.attempt;
    if(!armed)return {kind:'撤销',reason:'首帧前未确认设置，保持零开麦',opens:0,writes:0,sends:0,settings:0,enable:0,auth:0,legacyPreview:0,audioUpload:0};
    return {...evaluate({...c,setupOnly:true,lane:null,lockAt:undefined}),opens:Number(c.start<c.stop)};
  }
  function summary(mode){
    const normal=rows.filter(c=>c.intent==='正文'&&c.expected==='正文');
    const eligible=rows.filter(c=>c.intent==='设置'&&c.expected==='暂记');
    const local=rows.filter(c=>c.route==='offline'&&c.intent==='设置');
    return {expected:rows.filter(c=>evaluate(c,mode).kind===c.expected).length,total:rows.length,
      candidate:eligible.filter(c=>evaluate(c,mode).kind==='暂记').length,eligible:eligible.length,
      clearDictation:normal.filter(c=>evaluate(c,mode).writes===1).length,normal:normal.length,
      falseWrite:local.filter(c=>evaluate(c,mode).sends>0).length,settings:local.length};
  }
  return {rows,evaluate,protectedEntry,recover,summary};
})();
if(typeof module!=='undefined')module.exports=InRecording;
