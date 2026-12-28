'use strict';
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {setImmediate: settle} = require('node:timers/promises');
const ts = require('typescript');

// Run the Android home handlers against the same isolated SQLite/controller as the recovery tests.
// Native widgets are opaque nodes. This checks actions and text, not Android layout or touch dispatch.
function evaluate(fileName, modules) {
  const code = readFileSync(join(__dirname, '../../src', fileName), 'utf8');
  const {outputText} = ts.transpileModule(code, {fileName, compilerOptions:{target:ts.ScriptTarget.ES2022,
    module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX, esModuleInterop:true}});
  const result = {};
  new Function('exports','require','__DEV__',outputText)(result, key => modules[key] || {}, false);
  return result;
}

exports.phone = async function phone(app, receiver, socket) {
  const slots=[], effects=[], calls=[], opens=[];
  let cursor=0, mounted=false, nodes;
  const noop=()=>{};
  const react={useCallback:f=>f, useRef:current=>slots[cursor++]??={current},
    useState(initial){
      const i=cursor++;
      if(!mounted)slots[i]=typeof initial==='function'?initial():initial;
      return [slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value}];
    },useEffect(fn){if(!mounted)effects.push(fn)},useLayoutEffect(fn){if(!mounted)effects.push(fn)}};
  const modules={react,'react/jsx-runtime':require('react/jsx-runtime'),
    'react-native':{Platform:{OS:'android',Version:33},StyleSheet:{create:v=>v},
      useWindowDimensions:()=>({width:393,height:820,fontScale:1}),
      AppState:{currentState:'active',addEventListener:()=>({remove:noop})},View:'View',Text:'Text',Pressable:'Pressable'},
    'expo-modules-core':{requireOptionalNativeModule:()=>({exchangeOnce:assert.fail})},
    'expo-localization':{useLocales:()=>[{languageTag:'zh'}]},'react-native-safe-area-context':{useSafeAreaInsets:()=>({bottom:0})},
    './voiceRuntime':{isBrowser:false,useVoiceStream:noop,isControlledVoice:()=>false,isCandidateTrialFixture:()=>false,
      isCandidateTrialAvailable:()=>false,getPermission:async()=>true,openStore:async()=>app.store,
      createVoiceController(store,stream,update,refresh){
        app.controller.update=update;app.controller.refresh=refresh;
        return {get busy(){return app.controller.busy},recovery:()=>app.controller.recovery(),
          begin(config,preview,invocation,onFinal,gate,prepared){
            calls.push({config,preview,invocation,onFinal,gate,prepared});
            return app.controller.begin(config,onFinal,gate,prepared);
          },finish:format=>app.controller.finish(format),cancel:()=>app.controller.cancel(),
          cancelWaiting:()=>app.controller.cancelWaiting()};
      }},
    './voiceFeedback':{useVoiceFeedback:()=>({emit:noop,emitCaptureBlocked:noop,clearGesture:noop})},
    './gestureRings':{useGestureRings:()=>({reset:noop})},'./webPointer':{useWebPointer:noop},
    './gestureBoundaryFeedback':{createGestureBoundaryFeedback:()=>({end:noop})},
    './DraftToolbar':{DraftToolbar:'DraftToolbar',DeviceRail:'DeviceRail'},'./refinement/useNativeSegmentReview':{useNativeSegmentReview:noop},
    './refinement/automaticRefinement':{AutomaticRefinement:class{setGrant(){}}},
    './receiverDelivery':require('../../src/receiverDelivery.ts'),
    './i18n':require('../../src/i18n'),'./storage':require('../../src/storage.ts'),
    './asrRoute':require('../../src/asrRoute.ts'),'./asr':require('../../src/asr.ts'),
    './offlinePolicy':require('../../src/offlinePolicy.ts'),'./core':require('../../src/core.ts'),
    './xfyunSocket':require('../../src/xfyunSocket.ts'),
    './asrDiscovery':{checkLanIat:assert.fail,probeBatchAsr:assert.fail,discoverAsrServices:assert.fail},
    './onlineAsr':{openXfyunDirect:revision=>{
      assert.equal(revision,socket.revision);
      opens.push(revision);
      if(!socket.deferred)queueMicrotask(()=>socket.refusal?socket.onerror?.(socket.refusal):socket.onopen?.());
      return socket;
    }},
  };
  Object.assign(app.store,{pendingFinal:()=>null,trialSegments:()=>[],automaticRefinement:()=>null,
    saveSettings:next=>Object.assign(app.settings,next),receiver:()=>({review:()=>null,current:()=>({entry:null,segment:null})})});
  Object.assign(receiver,{cancelSelectionCheck:noop,checkSelection:assert.fail,refresh:assert.fail,discover:assert.fail});
  modules['./receiverDeliveryActions']=evaluate('receiverDeliveryActions.ts',modules);
  modules['./useReceiverConnection']={...evaluate('useReceiverConnection.ts',modules),useReceiverConnection:()=>receiver};
  modules['./VoiceSettings']=evaluate('VoiceSettings.tsx',modules);
  modules['./asrReadiness']=evaluate('asrReadiness.ts',modules);
  const Main=evaluate('App.tsx',modules).default().props.children.type;
  function render(){
    cursor=0;nodes=new Map();
    function visit(node){
      if(Array.isArray(node))return node.forEach(visit);
      if(!node?.props)return;
      nodes.set(node.props.testID||node.type,node.props);visit(node.props.children);
    }
    visit(Main());mounted=true;
    for(const effect of effects.splice(0))effect();
  }
  render();await settle();render();
  return {render,calls,opens,get:key=>nodes.get(key)};
};
