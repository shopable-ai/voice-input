// Source guard for the home skin. Real device acceptance is tracked separately.
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const file=f=>readFileSync(join(__dirname,'..','src',f),'utf8');
test('Cloud home displays the controller state; only the dev Web runtime can select the UI fixture',()=>{
  const app=file('App.tsx'),sky=file('CloudHome.tsx');
  const web=file('voiceRuntime.web.ts'),android=file('voiceRuntime.ts');
  for(const src of [app,sky,android,file('DraftToolbar.tsx')]){
    assert.doesNotMatch(src,/__voiceInputUiTest|preview\.html|preview\.js|回来的路上，去花店|海边的周末|中文草稿/);
  }
  assert.match(web,/controlledVoice = \(\) => __DEV__ &&/);
  assert.match(web,/new LocalVoiceController\(store, new BrowserPcmCapture/);
  assert.match(web,/if \(!input\) return production\.begin/);
  for(const call of ['recovery.begin(','legacy.begin(','active().setFormat(','active().finish(','active().cancel(','recovery.retryRecording('])
    assert.ok(android.includes(call),call);
  for(const call of ['createVoiceController(local,stream','capture?.begin(config','controller.current?.setFormat?.(f)',
    'controller.current?.finish(f)',"controller.current.finish('plain')","controller.current?.finish('cancel')",
    'view.text||','voice-transcript-caption',"recording={view.phase==='recording'}",
    "view.phase==='recording'&&!practice&&!handsFreeActive&&<View style={s.waveRow}",'controller.current?.retryRecording?.','<ReceiverDeliveryPanel'])
    assert.ok(app.includes(call),call);
  assert.doesNotMatch(sky,/WebView|fetch\(|WebSocket|setView\(|setCandidate\(|Math\.random\(|\bcontroller\b\./);
  assert.equal(app.match(/<RecordingClock label=/g)?.length,2);
  assert.match(sky,/recording\?<VoiceMark inside live/);
  assert.match(sky,/handsFree\?<View testID="cloud-stop"/);
  assert.ok(sky.includes('1240:1920')&&sky.includes('orb-spark-'));
  assert.ok(app.includes('testID="cloud-center-stop"')&&app.includes("'hands-free':'voice-tap'"));
  assert.doesNotMatch(sky,/Math\.random|setInterval.*level/i);
});
