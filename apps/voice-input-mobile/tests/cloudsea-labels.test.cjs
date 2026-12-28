// Run without a browser, audio device or network. Render the real board and
// transcript with React's server renderer. Record host ownership, not pixels.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
const web = require('react-native-web');
const {classify,downThreshold} = require('../../../packages/voice-input-core/gesture');
const {formatLabel} = require('../src/i18n');
const h = React.createElement;
let anchors = [];
const layer = React.createContext({animated:false, opacity:1});
function view(animated) {
  return function Host({testID,style,children}) {
    const parent = React.useContext(layer);
    const box = web.StyleSheet.flatten(style)||{};
    const value = box.opacity;
    const driver = value instanceof web.Animated.Value;
    const state = {animated:parent.animated||animated, opacity:parent.opacity*
      (box.display==='none'?0:driver?value.__getValue():value??1)};
    if(testID?.startsWith('anchor-')){
      const child = React.Children.only(children);
      const label = web.StyleSheet.flatten(child.props.style);
      anchors.push({id:testID.slice(7),...state,x:box.left+box.width/2,y:box.top+box.height/2,
        w:box.width,h:box.height,z:box.zIndex,text:child.props.children,
        font:label.fontSize,line:label.lineHeight,padX:label.paddingHorizontal||0,padY:label.paddingVertical||0});
    }
    return h(layer.Provider,{value:state},h('div',{'data-testid':testID},children));
  };
}
const rn = {View:view(false),Text:({children})=>h('span',null,children),Image:()=>null,
  Platform:{OS:'android'},AppState:{currentState:'active'},StyleSheet:web.StyleSheet,
  Easing:web.Easing,useWindowDimensions:()=>({fontScale:1,scale:2.75}),
  Animated:{Value:web.Animated.Value,View:view(true),Image:()=>null,Text:()=>null}};
function component(file){
  const source=fs.readFileSync(path.join(__dirname,'..','src',file),'utf8');
  const options={module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true};
  const code=ts.transpileModule(source,{fileName:file,compilerOptions:options}).outputText;
  const out={};
  const load=id=>id==='react-native'?rn:id==='./i18n'?require('../src/i18n'):
    id==='./cloudArtwork'?{art:{orb:{}}}:id.endsWith('.png')?{}:
    id==='./gestureRings'?component('gestureRings.ts'):require(id);
  new Function('require','exports',code)(load,out);
  return out;
}
const {CloudBoard}=component('CloudHome.tsx');
const {TranscriptText}=component('TranscriptText.tsx');
function frame({full,size,active=true,guide=true,practice=false,handsFree=false,candidate,partial='',reduced=false}){
  anchors=[];
  const rings={outer:1,inner:1,reducedMotion:reduced};
  const markup=renderToStaticMarkup(h(CloudBoard,{size,full,guide,active,candidate,practice,handsFree,
    recording:active&&!practice,locale:'zh',rings,run:false}));
  const caption=partial?renderToStaticMarkup(h(TranscriptText,{text:partial})).replace(/<[^>]*>/g,''):'';
  assert.equal(caption,partial);
  assert.ok(markup.includes('gesture-board'));
  if(!guide||handsFree||!active){assert.equal(anchors.length,0);}
  else if(candidate==='plain'){assert.equal(anchors.length,11);}
  else{
    assert.equal(anchors.length,1);
    const a=anchors[0];
    assert.equal(a.id,candidate);
    assert.ok(a.text.includes(candidate==='cancel'&&practice?'归中':formatLabel('zh',candidate)),a.text);
  }
  return {full,size,active,guide,practice,handsFree,candidate,caption,reduced,anchors};
}
const down=downThreshold(146);
const pathPoints=[
  [0,0,'plain'],[50,0,'h3'],[82,0,'h4'],[71,0,'h4'],[62,0,'h3'],
  [44,44,'bold'],[0,54,'nl'],[0,103,'nn'],[0,95,'nn'],[0,86,'nl'],
  [-44,44,'quote'],[-50,0,'h2'],[-85,0,'h1'],[-71,0,'h1'],[-60,0,'h2'],
  [-45,-45,'list'],[0,-50,'cancel'],[44,-44,'todo'],[50,0,'h3'],
  [0,-52,'cancel'],[0,0,'plain'],[50,0,'h3'],[-53,0,'h2'],[0,-52,'cancel']
];
const trace=[];
for(const [full,size] of [[true,389],[false,312],[false,191],[false,112],[false,64]]){
  for(const reduced of [false,true]){
    const base={full,size,reduced};
    let candidate='plain';
    let partial='';
    for(const [dx,dy,expected] of pathPoints){
      candidate=classify(dx,dy,candidate,down);
      assert.equal(candidate,expected);
      if(candidate==='h3'&&!partial)partial='测试';
      if(candidate==='bold')partial='测试字幕';
      trace.push({...frame({...base,candidate,partial}),dx,dy});
    }
    trace.push(frame({...base,active:false,candidate:'plain',guide:false}));
    trace.push(frame({...base,candidate:'plain'}));
    trace.push(frame({...base,candidate:'h3',partial:'新一段'}));
    trace.push(frame({...base,candidate:'cancel',practice:true}));
    trace.push(frame({...base,candidate:'h2',guide:false,partial:'保留字幕'}));
    trace.push(frame({...base,candidate:'plain',handsFree:true,partial:'免按住'}));
  }
}
const selected=trace.filter(f=>f.anchors.length===1);
const risk=f=>f.anchors[0].animated;
const clipped=f=>{const a=f.anchors[0];return a.w-2*a.padX<a.text.length*a.font||a.h-2*a.padY<a.line};
const counts={frames:trace.length,picked:selected.length,animatedHosts:selected.filter(risk).length,
  insufficientBox:selected.filter(clipped).length,nonOpaque:selected.filter(f=>f.anchors[0].opacity!==1).length};
console.log(JSON.stringify(counts));
if(process.env.CLOUDSEA_LABEL_TRACE)fs.writeFileSync(process.env.CLOUDSEA_LABEL_TRACE,JSON.stringify({counts,trace})+'\n');
assert.equal(counts.animatedHosts,0,'a selected label must never inherit a guide animation host');
assert.equal(counts.insufficientBox,0,'a selected label must fit even on a small board');
assert.equal(counts.nonOpaque,0,'selected labels must be opaque');
