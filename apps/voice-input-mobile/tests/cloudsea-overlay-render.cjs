// RN Web server render, synthetic geometry only. No Expo export, Android build,
// device, browser app session, speech service or receiver. Hosts are inert.
// CLOUDSEA_OVERLAY_PROOF=<output> node --test --test-name-pattern='Cloudsea isolated' tests/focused-voice-overlap.test.cjs
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {setImmediate:settle}=require('node:timers/promises');
const React=require('react'), rn=require('react-native-web');
const {renderToStaticMarkup}=require('react-dom/server');
const {chromium}=require('playwright');

module.exports=async ({t,home,threeComputers,connectionFor,out})=>{
  fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch({channel:process.env.VOICE_BROWSER_CHANNEL||'chromium'});
  t.after(()=>browser.close());
  const assets=new Map(), results=[];
  const asset=id=>{
    if(!id.endsWith('.png'))return {};
    const url='https://assets.invalid/'+path.basename(id);
    const file=path.resolve(__dirname,'../src',id);
    assert.ok(!assets.has(url)||assets.get(url)===file);
    assets.set(url,file);
    return {uri:url};
  };
  for(const [width,height,top,bottom] of [[393,851,49,24],[320,568,0,0],[844,390,0,0]]){
    const page=await browser.newPage({viewport:{width,height},hasTouch:true});
    await page.route('**/*',r=>assets.has(r.request().url())?r.fulfill({path:assets.get(r.request().url())}):r.abort());
    const viewport={width,height,fontScale:1,scale:2.75};
    const host={asset,install(modules,load){
      // SSR has no onLayout. Seed only the sky frame. Measure the pane and
      // feed its actual Chromium boxes into the real App onLayout callbacks.
      const react={...React,useState:init=>React.useState(init?.width===0&&init?.height===0?viewport:init)};
      const image=component=>props=>React.createElement(component,{...props,defaultSource:props.source});
      const imports={react,'react/jsx-runtime':require('react/jsx-runtime'),'./i18n':require('../src/i18n'),
        'react-native':{...rn,Image:image(rn.Image),Animated:{...rn.Animated,Image:image(rn.Animated.Image)},useWindowDimensions:()=>viewport},'./webPointer':modules['./webPointer'],
        './gestureRings':modules['./gestureRings']};
      Object.assign(modules['react-native'],imports['react-native']);
      modules['react-native-safe-area-context'].SafeAreaView=rn.View;
      modules['./AppOverlays'].AppOverlay=()=>null;
      modules['./gestureRings'].useGestureRings=()=>({outer:1,inner:1,reducedMotion:true,reset(){},play(){}});
      imports['./useDeviceRailMotion']=load('useDeviceRailMotion.ts',imports);
      imports['./cloudArtwork']=load('cloudArtwork.ts',imports,asset);
      for(const file of ['DraftToolbar','CloudHome','TranscriptText'])modules['./'+file]=load(file+'.tsx',imports,asset);
      host.toolbar=modules['./DraftToolbar'].DraftToolbar;
      host.rail=modules['./DraftToolbar'].DeviceRail;
    }};
    const w=threeComputers(['panel']),row=w.rows[0];
    Object.assign(row,{reason:'panel-draft-unbound',target:null,receiveReady:false,applyReady:false});
    const current=connectionFor(row);
    Object.assign(w.receiver,current,{computers:[current]});
    w.settings={devicesExpanded:false,localInputPairingEpoch:row.pairingEpoch};
    const h=await home(t,w,[],host);
    const toolbar=()=>h.nodes.get(host.toolbar);
    const paint=async ()=>{
      h.render();
      const tree=React.cloneElement(host.tree,{style:[host.tree.props.style,{paddingTop:top,paddingBottom:bottom}]});
      const html=renderToStaticMarkup(tree);
      await page.setContent('<!doctype html><meta charset="utf-8"><style>'+rn.StyleSheet.getSheet().textContent+
        'body{display:flex;flex-direction:column;height:100vh;margin:0}</style>'+html);
      await page.evaluate(()=>Promise.all(Array.from(document.images,i=>i.decode())));
    };
    const measure=async tag=>{
      await paint();
      const boxes=await page.evaluate(()=>{
        const find=id=>document.querySelector('[data-testid="'+id+'"]');
        const box=n=>{if(n?.getClientRects().length){const {x,y,width,height}=n.getBoundingClientRect();return [x,y,width,height]}return null};
        const pane=find('voice-pane'), work=pane.parentElement.parentElement;
        const board=box(find('gesture-board'));
        const hit=(x,y)=>document.elementFromPoint(x,y);
        const inside=n=>{const [x,y,w,h]=box(n);return n.contains(hit(x+w/2,y+h/2))};
        const voiceHits=board?[-21,0,21].flatMap(dx=>[-21,0,21].map(dy=>pane.contains(hit(board[0]+board[2]/2+dx,board[1]+board[3]/2+dy)))):[];
        const rail=find('device-rail'),caption=find('voice-caption-window');
        return {pane:box(pane),work:box(work),draft:box(find('draft-pane')),split:box(find('draft-splitter-line')),
          board,voiceHits,rail:box(rail),position:getComputedStyle(rail).position,
          visibleRail:getComputedStyle(rail).opacity==='1'&&!!box(rail),
          caption:box(caption),content:caption?.scrollHeight,extra:!!find('voice-computer-action'),
          header:['cloud-local','cloud-computer'].map(id=>inside(find(id))),
          tap:find('voice-tap')?inside(find('voice-tap')):null};
      });
      if(!tag)return boxes;
      assert.ok(!boxes.extra&&boxes.voiceHits.length===9&&boxes.voiceHits.every(Boolean),JSON.stringify(boxes));
      assert.ok(boxes.header.every(Boolean)||tag==='partial');
      if(boxes.caption)assert.equal(boxes.caption[3],40);
      if(boxes.visibleRail){
        assert.equal(boxes.position,'absolute');
        assert.ok(Math.abs(boxes.rail[1]-boxes.work[1]-8)<.1);
        assert.ok(boxes.rail[0]>width/2+22);
      }
      if(tag!=='partial'){
        await page.getByTestId('cloud-local').focus();
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(()=>document.activeElement.dataset.testid),'cloud-computer');
        await page.evaluate(()=>{
          document.addEventListener('touchstart',e=>window.hit=e.target.closest('[role=button]')?.dataset.testid,{once:true});
        });
        const [x,y,w,h]=boxes.board;
        await page.touchscreen.tap(x+w/2,y+h/2);
        assert.equal(await page.evaluate(()=>window.hit),'voice-pane');
        boxes.keyboard='cloud-computer';boxes.touch='voice-pane';
      }
      if(tag==='failed')assert.ok(boxes.tap,'check failed: phone tap must still be hit');
      if(tag==='partial')assert.ok(!boxes.visibleRail&&boxes.content>40,JSON.stringify(boxes));
      const name=width+'-'+(toolbar().full?'full':'split')+'-'+tag;
      results.push({name,...boxes});
      if(width===393 && ['failed','closed','partial'].includes(tag)) {
        // Chromium does not run React effects on static markup. Do not claim
        // automatic scrolling. Use the measured tail for the illustration.
        if(tag==='partial')await page.getByTestId('voice-caption-window').evaluate(n=>n.scrollTop=n.scrollHeight);
        await page.screenshot({path:path.join(out,name+'.jpg'),quality:90});
      }
      return boxes;
    };
    for(const full of [false,true]){
      if(toolbar().full!==full){toolbar().onFull();h.render()}
      const layout=(box)=>({nativeEvent:{layout:{width:box[2],height:box[3]}}});
      const work=host.tree.props.children.find(n=>n?.props?.onLayout&&n.type===rn.View);
      work.props.onLayout(layout((await measure()).work));
      h.render().onLayout(layout((await measure()).pane));
      const closed=await measure('closed');
      toolbar().onToggleDevices();
      const open=await measure('open');
      h.nodes.get(host.rail).devices[0].onPress();await settle();
      const failed=await measure('failed');
      await h.press();h.partial('本地测试文字，核对短句和长句的滚动。'.repeat(12)+'最后两行。');
      const partial=await measure('partial');
      for(const state of [open,failed,partial])for(const key of ['pane','work','draft','split','board'])
        assert.deepEqual(state[key],closed[key],key+' shifted');
      await h.release({identifier:1,pageX:80,pageY:535});h.render();
      assert.equal(h.nodes.get(host.rail).expanded,false);
      assert.equal(h.nodes.get(host.rail).dismissed,true);
      assert.ok(toolbar().localSelected);
    }
    assert.deepEqual(w.calls,[]);
    await page.close();
  }
  fs.writeFileSync(path.join(out,'geometry.json'),JSON.stringify(results,null,2)+'\n');
  console.log(results.length+' RN Web static layout samples, '+results.length*9+' center hit tests');
};
