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
for(const f of FORMATS){assert.equal(formatLabel('zh',f),LABELS[f]);for(const l of ['en','ja'])assert.ok(formatLabel(l,f));}
const messages=["本地存储读取失败","无法打开本地文稿数据库","设置保存失败","无法读取","服务地址无效","请填写实际授权的 HTTPS /recognize 地址，或关闭服务授权。","已保存","文稿版本已变化，未覆盖；请先复制编辑内容","清空文稿？","将同时清除待确认段和原始转写。","此操作将清除文稿与其原始转写。","取消","清空","已清空","清空失败，文稿未确认修改","已保存到本地文稿","确认失败，文稿状态待核验","放弃未确认段？","不会删除已经保存的文稿。","放弃","未确认段已放弃","未能处理该段","已复制","复制失败","请先在设置中授权麦克风","电脑连接","显示文稿","全屏语音","设置","保存文稿","编辑文稿","复制全文","清空文稿","Markdown 源文","调整文稿高度","上次语音段未确认，无可恢复文字。","查看并确认终稿","复制待确认文字","放弃待确认段","语音操作区","按住说话并滑动选择 Markdown 格式，向上取消","开始或结束语音输入","已选择 ","按住说话","松手取消","松手识别","确认终稿","关闭并保存","读取手机 IP…","重新读取 IP","已授权","授权","文稿","本地文稿","取消本段","确认写入文稿","暂无可确认终稿","电脑自动发现、安全配对与发送尚未接入；不会向未授权电脑发送文字。","麦克风权限","语音识别服务","已确认并授权此 HTTPS 服务","当前只支持仓库 FunASR HTTP 文件契约候选（松手后识别，再确认全文）。必须使用您核验过的服务；尚未接入实时 WS，不会自动上传至默认地址。","识别语言","方向文字","震动反馈","远档双短震","点选本次格式","选择后回到语音区，按住说话或使用屏幕阅读器的开始/结束操作；上滑仅取消当前段。静音撤销在证据齐备前禁用。","录音资源未确认释放，请重启应用","请先在设置中配置并授权实际识别服务","需要已授权的 HTTPS /recognize 服务","请先处理上次未确认的语音段","启动麦克风…","录音中","无法创建可靠语音段，请检查本地存储","取消中…","识别中（松手后）","录音已中断","已取消本段","没有有效文字，未修改文稿","请确认最终文字","录音资源异常，请重启应用","本段未确认；请处理待确认内容","普通文字","换行","双换行","列表","待办","引用","加粗","界面语言","跟随系统","界面语言与识别语言独立；当前 HTTP 仅支持中文和英文，不保证混合语音识别。"];
messages.push('需要已授权的 WSS 或 HTTPS /recognize 服务','当前流式服务使用中文识别，请在设置中选择中文',
 '无法启动麦克风，请检查权限后重说','未检测到麦克风。连接设备后在设置中重试。','流式识别连接已中断，请重说','识别超时，请重说','识别未完成，请重说',
 '请填写有效的 WSS 或 HTTPS /recognize 地址。','授权此识别服务','WSS 实时显示中文转写。HTTPS /recognize 在录音结束后转写。最终文字直接保存到本地文稿。','本机调试地址');
const directMessages=['松手完成','恢复语音段','正在识别本段…','录音超时，未保存本段','本段未能写入文稿'];
messages.push(...directMessages);
messages.push('识别服务尚未配置','识别服务未授权','识别提示音','打开语音设置','原始转写已保存');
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
for(const m of ['应用地址','识别服务地址','当前地址','请填写有效的 WSS 或 HTTPS /recognize 地址。','偏好设置','下一段格式','点击录音','只用于下一段录音，之后恢复普通文字。']){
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
