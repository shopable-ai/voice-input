'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {options,languageTags,languageNames,normalizePreference,resolveLocale,translate,formatLabel}=require('../src/i18n');
const {FORMATS,LABELS}=require('../../../packages/voice-input-core/gesture');
assert.deepEqual(options,['system','zh','en','ja']);
assert.deepEqual(languageTags,{zh:'zh-Hans',en:'en',ja:'ja'});
assert.deepEqual(languageNames,{zh:'简体中文',en:'English',ja:'日本語'});
assert.equal(normalizePreference(undefined),'system');
assert.equal(normalizePreference('invalid'),'system');
assert.equal(resolveLocale('system','zh-Hans-CN'),'zh');
assert.equal(resolveLocale('system','zh-Hant-TW'),'zh');
assert.equal(resolveLocale('system','EN_US'),'en');
assert.equal(resolveLocale('system','ja-JP'),'ja');
assert.equal(resolveLocale('system','fr-FR'),'en');
assert.equal(resolveLocale('system',undefined),'en');
assert.equal(resolveLocale('en','zh-CN'),'en');
assert.equal(resolveLocale('ja','en-US'),'ja');
const expo=require('../app.json').expo;
assert.equal(expo.name,'Yulian');
const iosRoot=path.resolve(__dirname,'../ios/VoiceInput');
const infoPlist=fs.readFileSync(path.join(iosRoot,'Info.plist'),'utf8');
const draftConflict='暂时打不开本地文稿。如果还开着其他「语链」页面，请关闭那一页，再点「重试」。';
for(const [locale,brand] of Object.entries({zh:'语链',en:'Yulian',ja:'Yulian'})){
 assert.equal(translate(locale,'语链'),brand);
 assert.ok(translate(locale,draftConflict).includes(brand));
 const ios=require(path.resolve(__dirname,'..',expo.locales[languageTags[locale]])).ios;
 const native=fs.readFileSync(path.join(iosRoot,'Supporting',languageTags[locale]+'.lproj','InfoPlist.strings'),'utf8');
 assert.equal(ios.CFBundleDisplayName,brand);
 for(const key of ['CFBundleDisplayName','NSMicrophoneUsageDescription','NSLocalNetworkUsageDescription']){
  assert.ok(ios[key].includes(brand),locale+' '+key);
  assert.ok(native.includes('"'+key+'" = '+JSON.stringify(ios[key])+';'),locale+' native '+key);
  if(locale==='en') assert.ok(infoPlist.replace(/>\s+</g,'><').includes('<key>'+key+'</key><string>'+ios[key]+'</string>'),key);
 }
}
for(const f of FORMATS){assert.equal(formatLabel('zh',f),LABELS[f]);for(const l of ['en','ja'])assert.ok(formatLabel(l,f));}
const messages=["本地存储读取失败","暂时打不开本地文稿。",draftConflict,"设置保存失败","无法读取","服务地址无效","请填写实际授权的 HTTPS /recognize 地址，或关闭服务授权。","已保存","文稿版本已变化，未覆盖；请先复制编辑内容","清空文稿？","将同时清除待确认段和原始转写。","此操作将清除文稿与其原始转写。","取消","清空","已清空","清空失败，文稿未确认修改","已保存到本地文稿","确认失败，文稿状态待核验","放弃未确认段？","不会删除已经保存的文稿。","放弃","未确认段已放弃","未能处理该段","已复制","复制失败","请先在设置中授权麦克风","电脑连接","显示文稿","全屏语音","设置","保存文稿","编辑文稿","复制全文","清空文稿","Markdown 源文","调整文稿高度","上次语音段未确认，无可恢复文字。","查看并确认终稿","复制待确认文字","放弃待确认段","语音操作区","按住说话并滑动选择 Markdown 格式，向上取消","开始或结束语音输入","按住说话","松手取消","松手识别","确认终稿","关闭并保存","读取手机 IP…","重新读取 IP","已授权","授权","文稿","本地文稿","取消本段","确认写入文稿","暂无可确认终稿","电脑自动发现、安全配对与发送尚未接入；不会向未授权电脑发送文字。","麦克风权限","语音识别服务","已确认并授权此 HTTPS 服务","当前只支持仓库 FunASR HTTP 文件契约候选（松手后识别，再确认全文）。必须使用您核验过的服务；尚未接入实时 WS，不会自动上传至默认地址。","识别语言","方向文字","震动反馈","远档双短震","录音资源未确认释放，请重启应用","请先在设置中配置并授权实际识别服务","需要已授权的 HTTPS /recognize 服务","请先处理上次未确认的语音段","启动麦克风…","录音中","无法创建可靠语音段，请检查本地存储","取消中…","识别中（松手后）","录音已中断","已取消本段","未识别到内容，可重说","请确认最终文字","录音资源异常，请重启应用","本段未确认；请处理待确认内容","普通文字","换行","双换行","列表","待办","引用","加粗","界面语言","跟随系统","界面语言与识别语言独立；当前 HTTP 仅支持中文和英文，不保证混合语音识别。"];
messages.push('需要已授权的 WSS 或 HTTPS /recognize 服务','当前流式服务使用中文识别，请在设置中选择中文',
 '无法启动麦克风，请检查权限后重说','未检测到麦克风。连接设备后在设置中重试。','流式识别连接已中断，请重说','识别超时，请重说','识别未完成，请重说',
 '请填写有效的 WSS 或 HTTPS /recognize 地址。','授权此识别服务','WSS 实时显示中文转写。HTTPS /recognize 在录音结束后转写。最终文字直接保存到本地文稿。','本机调试地址');
const directMessages=['松手完成','恢复语音段','正在识别本段…','录音超时，未保存本段','本段未能写入文稿','停录前未识别到语音，请重说'];
messages.push(...directMessages);
messages.push('正在向电脑发送…','撤销上一句','↑ 上滑撤销上一句','已撤销电脑上的上一句');
messages.push('↓ 下滑换行','松手换行','正在请求电脑换行…','换行结果待查。再次使用「换行」可查询原操作。','请在 Mac 上回到上一句写入的原输入框。');
messages.push('识别服务尚未配置','识别服务未授权','输入反馈','识别提示音','打开语音设置','原始转写已保存');
messages.push('百度语音识别','撤回识别服务授权','撤回识别服务授权？','取消本段并撤回授权',
 '授权撤回未保存，请在语音服务中重试。','请先确认这个地址由谁接收和处理录音。',
 '仍在录音。撤回将立即停止发送并取消本段，已发送的音频无法收回。',
 '电脑直写就绪时，轻点语音状态框开始录音，再点「停止」。按住中央手柄说话，松手结束。');
messages.push('有录音未写入，可在语音服务设置中处理。','这段录音未保存，请再说一次。',
 '处理失败录音后，后续录音会按顺序写入。');
messages.push('正在查找电脑…','暂时无法查找电脑。请重试。',
 '发现的电脑','配对和发送暂不可用，当前写入本地文稿。');
const receiverMessages=[
 '没有找到电脑。请确认两台设备在同一局域网且电脑已开启接收，再查找或手动填写地址。',
 '请输入电脑上「连接手机」显示的六位码。','例如 办公电脑','请对准电脑','请先手选电脑','已确认电脑',
 '手选电脑后退出指向选机。','已写入电脑','电脑已完成写入','已在电脑换行','电脑接收设置已更改。结果待查，请查询原投递。',
 '刷新状态只检查连接，不发送文稿。',
 '松手或点「停止」后，终稿自动发送到这台电脑。',
];
messages.push(...receiverMessages);
const pointing=fs.readFileSync(path.join(__dirname,'../src/PointingSetup.tsx'),'utf8');
const progress='对准{position} · 第 {attempt} 次（已采集 {count}/15）';
const pointingMessages=[...new Set([...pointing.matchAll(/'([^'\n]*[\u3400-\u9fff][^'\n]*)'/g)]
 .map(match=>match[1]).filter(key=>!key.startsWith(' ')))]; // Exclude suffixes matched against connection errors.
assert.ok(pointingMessages.includes(progress));
assert.doesNotMatch(pointing,/(?:accessibilityLabel|label|placeholder)="[^"]*[\u3400-\u9fff]|>[^<{\n]*[\u3400-\u9fff][^<{\n]*<\/Text>/);
for(const locale of ['zh','en','ja']){
 for(const key of pointingMessages){
  const label=translate(locale,key);
  assert.doesNotMatch(label,/去向|写入位置|面板|光标|电脑文稿|输入框|destination|panel|cursor|input field|送信先|パネル|カーソル|入力欄/i);
  assert.deepEqual(label.match(/\{\w+\}/g),key.match(/\{\w+\}/g));
 }
}
const counts='已配对 {count} 台 · 在线 {online} 台';
const refreshed='已连接 {count} 台已配对电脑';
const tried='已试指 {tried}/{total} 台。请核对结果，指错时先重新校准。';
assert.ok(pointingMessages.includes(tried));
messages.push(counts,refreshed,'手机 IP','已选','尚未配置电脑','没有发现其他电脑。','手动填写',
 '选择后会填入地址。请用电脑上的六位码配对。','先检查这个地址是否属于已配对电脑。',
 '已启用指向选机。手选电脑或本地文稿即可退出。','手选电脑',
 '写入成功提示','展开','收起','手机提示','短音一','短音二','短音三','报电脑名','静音',
 '（提示音已关闭）','提示音已关闭，可在偏好设置中开启。','电脑提示需接收器支持，启用后手机不再提示成功。报名字使用电脑端名称。');
messages.push(...pointingMessages.filter(key=>!messages.includes(key)));
for(const locale of ['zh','en','ja']){
 assert.deepEqual(translate(locale,counts).match(/\{\w+\}/g),['{count}','{online}']);
 assert.deepEqual(translate(locale,refreshed).match(/\{\w+\}/g),['{count}']);
 assert.deepEqual(translate(locale,tried).match(/\{\w+\}/g),['{tried}','{total}']);
 assert.notEqual(translate(locale,'展开'),translate(locale,'收起'));
 assert.equal(new Set(['手机提示','短音一','短音二','短音三','报电脑名','静音'].map(key=>translate(locale,key))).size,6);
}
for(const locale of ['zh','en','ja']){
 for(const message of receiverMessages)assert.doesNotMatch(translate(locale,message),/Mac|Windows|Wi-Fi|接收文字|Received text|受信テキスト|面板|光标|直写|电脑文稿|输入框|写入位置|panel|cursor|field|computer(?:’s|'s)? draft|パネル|カーソル|PC の下書き|入力欄/i);
 assert.match(translate(locale,'请在 Mac 的「隐私与安全性 → 辅助功能」中授权接收器。'),/Mac/);
 assert.match(translate(locale,'在 Mac 上聚焦要写入的可编辑输入框，然后按 ⌃⇧V。'),/Mac.*⌃⇧V/);
}
messages.push('正在读取接收目标…','正在检查连接…','在线','离线','电脑离线','需要重新配对','刷新状态','撤销配对',
 '正在撤销配对…','输入电脑上显示的六位配对码。','配对','正在配对…','配对失败，请重试。');
messages.push('编辑电脑','选填，六位新码','留空沿用原配对。新码仅在原配对失效时使用。','已沿用原配对，未使用新码。','删除电脑','删除后将解除配对。再次使用需要重新配对。','确认删除');
messages.push('请核对本段后发送','打开电脑连接','丢弃本段','无法连接已配对电脑。',
 '请核对当前文稿后发送','取消发送','请先处理上次未确认的投递',
 '原配对已失效，已保留原投递。','原配对不可用。请检查电脑连接。','当前语音段已变化，请重新核对。');
messages.push('试听无需麦克风。电脑完成、失败和待确认只播放声音，不震动。','请开启「识别提示音」后试听声音。','提示音与震动均已关闭。请开启「识别提示音」后试听声音。','录音尚未结束。请在麦克风释放后重试。');
for(const message of messages){
 assert.equal(translate('zh',message),message);
 for(const locale of ['en','ja']){
  const translated=translate(locale,message);
  assert.ok(translated.trim(),`empty ${locale} translation: ${message}`);
  if(locale==='ja'&&message==='引用')assert.equal(translated,'引用');
  else assert.notEqual(translated,message,`missing ${locale} translation: ${message}`);
 }
}
assert.equal(translate('en','按住说话'),'Hold to speak');
assert.equal(translate('ja','按住说话'),'長押しで話す');
assert.notEqual(translate('en','未检测到麦克风。连接设备后在设置中重试。'),'未检测到麦克风。连接设备后在设置中重试。');
assert.notEqual(translate('ja','未检测到麦克风。连接设备后在设置中重试。'),'未检测到麦克风。连接设备后在设置中重试。');
assert.equal(translate('en','__proto__'),'__proto__');
const app=fs.readFileSync(path.join(__dirname,'../src/App.tsx'),'utf8');
assert.ok(app.includes('view.text||(view.message?t(view.message)'));
const settings=fs.readFileSync(path.join(__dirname,'../src/VoiceSettings.tsx'),'utf8');
assert.ok(settings.includes("persist('uiLocale', value)"));
for(const m of ['应用地址','识别服务地址','当前地址','请填写有效的 WSS 或 HTTPS /recognize 地址。','偏好设置']){
 for(const l of ['en','ja'])assert.notEqual(translate(l,m),m);
}
assert.ok(!app.includes('LABELS['));
const controller=fs.readFileSync(path.join(__dirname,'../src/controller.ts'),'utf8');
for(const match of controller.matchAll(/(['"])([^'"\n]*[\u3400-\u9fff][^'"\n]*)\1/g))assert.ok(messages.includes(match[2]),'missing controller message: '+match[2]);
const refinementLabels=require('../src/refinement/labels.json');
for(const [zh,en,ja] of refinementLabels){
 assert.equal(translate('zh',zh),zh);
 assert.equal(translate('en',zh),en,'missing refinement English: '+zh);
 assert.equal(translate('ja',zh),ja,'missing refinement Japanese: '+zh);
}
console.log('i18n: '+refinementLabels.length+' refinement labels PASS');
console.log('i18n: locale resolution, migration fallback, '+messages.length+' messages, 12 gesture labels, raw text boundary and controller coverage PASS');
