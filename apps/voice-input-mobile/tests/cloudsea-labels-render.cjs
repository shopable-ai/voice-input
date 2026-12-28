// Offline, read-only snapshots of the production React Native Web components.
// No browser process, Metro, device, network or audio. Not screen captures.
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const React=require('react'),web=require('react-native-web');
const {renderToStaticMarkup:html}=require('react-dom/server');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const [input,output]=process.argv.slice(2);
assert.ok(input&&output,'supply component trace and output HTML paths');
const images={};
function asset(name){
  const uri='__ASSET_'+path.basename(name,'.png')+'__';
  images[uri]='data:image/png;base64,'+fs.readFileSync(name).toString('base64');
  return {uri,width:1,height:1};
}
// React Native Web normally waits for the browser image load event. Supply
// the original local bitmap as defaultSource too, so SSR includes it.
const exportRN=Object.create(web,{
  Image:{value:p=>React.createElement(web.Image,{...p,defaultSource:p.source})},
  Animated:{value:Object.create(web.Animated,{
    Image:{value:p=>React.createElement(web.Animated.Image,{...p,defaultSource:p.source})}
  })}
});
function component(file){
  const fileName=path.join(root,'src',file);
  const {outputText}=ts.transpileModule(fs.readFileSync(fileName,'utf8'),{fileName,
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}});
  const out={};
  const load=id=>id==='react-native'?exportRN:
    // Settle only the reduced-motion layout values. No timers or effects run.
    id==='react'?{...React,useLayoutEffect:f=>f()}:id==='./gestureRings'?component('gestureRings.ts'):
    id==='./cloudArtwork'?{art:{orb:asset(path.join(root,'android/app/src/main/res/drawable-nodpi/cloud_orb.png'))}}:
    id==='./i18n'?require('../src/i18n'):id.endsWith('.png')?asset(path.join(root,'src',id)):require(id);
  new Function('require','exports',outputText)(load,out);
  return out;
}
const {CloudBoard}=component('CloudHome.tsx'), {TranscriptText}=component('TranscriptText.tsx');
const data=JSON.parse(fs.readFileSync(input)).trace;
const results=[];
for (const f of data.filter(f=>f.reduced&&f.active&&[389,312].includes(f.size))) {
  const rings={inner:1,outer:1,reducedMotion:true};
  const board=html(React.createElement(CloudBoard,{...f,locale:'zh',recording:!f.practice,rings,run:false}));
  const text=f.caption?html(React.createElement(TranscriptText,{text:f.caption})):'';
  assert.ok(text.includes(f.caption));
  assert.ok(board.includes('__ASSET_cloud_orb__')&&board.includes('__ASSET_orbit__'));
  if(f.anchors.length===1)assert.ok(board.includes('__ASSET_fan__'));
  assert.equal((board.match(/data-testid="anchor-/g)||[]).length,f.anchors.length);
  for (const a of f.anchors) {
    assert.ok(board.includes('data-testid="anchor-'+a.id+'"'));
    assert.ok(board.includes('>'+a.text+'</'));
  }
  results.push({mode:f.full?'全屏':'半屏',size:f.size,action:!f.guide?'方向文字已关':f.handsFree?'免按住':
    f.practice?'练习归中':f.dx===undefined?'重新按住':f.candidate,vector:f.dx===undefined?'':[f.dx,f.dy].join(', '),text,board});
}
assert.equal(results.length,58);
const json=a=>JSON.stringify(a).replaceAll('<','\\u003c');
const outputHtml=`<!doctype html><html lang="zh"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>云海 · 换向时的文字</title>
<style>${web.StyleSheet.getSheet().textContent}
body{margin:0;color:#edf3ff;font-family:system-ui;background:#101a35}
main{max-width:520px;margin:auto;padding:20px 12px}h1{font-size:22px;margin:8px 0}
small,p{color:#c0cee8;line-height:1.6}article{background:#36436a;border-radius:24px;padding:8px 0}
#stage{display:grid;place-items:start center;overflow:hidden}#caption{height:42px;display:grid;align-items:center}
nav{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}
button{border:0;border-radius:9px;padding:12px;background:#e7eeff;color:#10234f;font-size:15px}button:disabled{opacity:.45}
input{width:100%}h2{font-size:17px;font-weight:500}
</style><main><small>云海 V3  ·  QA .7 组件回归</small>
<h1>换向时的标签与临时字幕</h1><p>以下为 React Native Web 静态组件输出，使用合成文字和减动状态。背景与控件用于对照，不代表手机屏幕或实际录音。</p>
<nav><button id="full">全屏尺寸</button><button id="half">半屏尺寸</button><button id="back">上一帧</button><button id="next">下一帧</button></nav>
<h2 id="title" aria-live="polite"></h2><article><div id="caption"></div><div id="stage"></div></article>
<input id="slider" aria-label="逐帧查看" type="range" min="0" max="57" value="1">
<small>中心按下到首字前留白。上滑进入取消区仍保留字幕，回中可继续。练习不录音，免按住或关闭方向文字时不显示托盘标签。</small>
</main><script>
const frames=${json(results)},assets=${json(images)},id=k=>document.getElementById(k);
function show(n){
  n=Math.max(0,Math.min(57,n));const f=frames[n];
  id('title').textContent=(n%29+1)+' / 29　'+f.mode+'　'+f.action+'　'+f.vector;
  id('slider').value=n;id('caption').innerHTML=f.text;
  id('stage').innerHTML=f.board.replace(/__ASSET_\\w+?__/g,k=>assets[k]);
  const scale=Math.min(1,id('stage').clientWidth/f.size);
  id('stage').style.gridTemplateColumns='100%';
  id('stage').style.height=f.size*scale+'px';
  const el=id('stage').querySelector('[data-testid="gesture-board"]');
  el.style.justifySelf='center';el.style.transformOrigin='top center';el.style.transform='scale('+scale+')';
  id('back').disabled=n===0;id('next').disabled=n===57;
}
id('slider').oninput=e=>show(+e.target.value);
id('full').onclick=()=>show(+id('slider').value%29);id('half').onclick=()=>show(+id('slider').value%29+29);
id('back').onclick=()=>show(+id('slider').value-1);id('next').onclick=()=>show(+id('slider').value+1);
window.onresize=()=>show(+id('slider').value);show(1);
</script></html>`;
fs.writeFileSync(output,outputHtml);
console.log(JSON.stringify({components:results.length,assets:Object.keys(images).length,bytes:fs.statSync(output).size}));
