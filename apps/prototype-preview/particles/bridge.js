/* Trusted host adapter. Must be installed after the existing preview controller. */
((w)=>{
'use strict';
const ids=Object.freeze({cloud:'cloud',rose:'rose',aurora:'aurora',front:'front',overhead:'overhead',
 light:'light',sculpture:'sculpture','voice-front':'front','voice-above':'overhead',
 'voice-light':'light','voice-statue':'sculpture'});
const mounted=new WeakMap();
function connect({phone=document.getElementById('phone'),strength='medium',lite=false,petal,reduced=false,pressPoint}={}){
  const home=phone.querySelector('#home');
  if(mounted.has(home))return mounted.get(home);
  const get=id=>document.getElementById(id);
  const live=()=>phone.classList.contains('live');
  const resolve=()=>{
    if(phone.classList.contains('breeze'))return 'fan';
    const key=phone.dataset.scene||get('skin')?.value;
    return Object.hasOwn(ids,key)?ids[key]:null;
  };
  const guarded=Array.from(home.querySelectorAll('header,#draft,#divider,#hold,#caption,#summary,#tap,footer,#reminder,#previewRail,.guide'));
  function guard(box){
    const sx=390/(box.width||390),sy=844/(box.height||844);
    const rect=(el,pad=0)=>{
      const b=el.getBoundingClientRect();
      if(!b.width||!b.height)return null;
      return [(b.left-box.left)*sx-pad,(b.top-box.top)*sy-pad,b.width*sx+pad*2,b.height*sy+pad*2];
    };
    const masks=guarded.map(el=>rect(el,el.id==='hold'?12:5)).filter(Boolean);
    const s=rect(get('stage'));
    const board=get('effectsBoard');
    const theme=resolve();
    const clip=board&&['front','overhead','light','sculpture'].includes(theme)?rect(board):null;
    if(clip&&theme==='light')clip[3]*=750/844;
    const tray=s&&[s[0]+s[2]/2,s[1]+s[3]/2,s[2]*(phone.dataset.layout==='full'&&['front','overhead','sculpture','light','fan'].includes(theme)?.24:.42)];
    return {masks,tray,clip};
  }
  const engine=w.YulianParticles.mount({host:home,theme:resolve(),strength,lite,guard,reduced,petal});
  const style=document.createElement('style');
  style.textContent=`
  .breeze #home[data-light-fx="medium"] .gestureHeart,
  .breeze #home[data-light-fx="medium"] .heartNote svg {
    fill:#ff8498;stroke:#fff4e5;stroke-width:1.12;
    filter:drop-shadow(0 1px 1px #600d2eaa) drop-shadow(0 0 3px #ff8d9677)
  }
  .breeze #home[data-light-fx="low"] .gestureHeart,
  .breeze #home[data-light-fx="low"] .heartNote svg {fill:#ff9eac;stroke:#fff3eb}
  `;
  document.head.append(style);
  const mode=matchMedia('(prefers-reduced-motion: reduce)');
  let wasLive=live(),wasChoice='',ended=false,asleep=false,motionOff=false;
  function sync(){
    if(ended)return;
    const theme=resolve(),active=live(),cancel=phone.classList.contains('cancelling');
    const picked=active?home.querySelector('.guide.chosen'):null;
    const choice=picked?.dataset.key||'';
    const paused=asleep||!theme||home.inert||phone.hidden||phone.dataset.layout==='text'||
      phone.classList.contains('dragging')||!!phone.querySelector('#morePanel:not([hidden]),#devicePicker:not([hidden]),#overlay:not([hidden]),dialog[open]');
    const quiet=!!(reduced||motionOff||get('still')?.checked||phone.classList.contains('still')||mode.matches);
    engine.set({theme,strength,lite,paused,reduced:quiet});
    if(theme==='fan'&&!paused&&!quiet&&strength!=='off')home.dataset.lightFx=strength;
    else delete home.dataset.lightFx;
    engine.invalidate();
    if(!active||cancel||choice==='cancel'||(wasChoice&&!choice)){
      if(wasLive||cancel)engine.cancel();
    }else if(!wasLive||(choice&&choice!==wasChoice)){
      // A directional change is the host's new label, including its near/far tier.
      // Never project raw drag samples onto another gesture classifier.
      const start=!wasLive;
      const b=(start?get(phone.classList.contains('held')?'hold':'tap'):picked).getBoundingClientRect();
      const point=(start&&pressPoint?.())||[b.x+b.width/2,b.y+b.height/2];
      const box=engine.canvas.getBoundingClientRect();
      if(box.width&&box.height)engine.action({
        key:start?'press':choice,
        target:[(point[0]-box.left)*390/box.width,(point[1]-box.top)*844/box.height],
        far:!start&&picked.classList.contains('far')
      });
    }
    wasLive=active;wasChoice=choice;
  }
  const observer=new MutationObserver(sync);
  observer.observe(phone,{attributeFilter:['class','data-layout','data-scene','data-hint','data-format','hidden']});
  observer.observe(home,{attributeFilter:['inert','hidden']});
  for(const target of phone.querySelectorAll('#morePanel,#devicePicker,#overlay,dialog,.guide,#previewRail,#summary')){
    observer.observe(target,{attributeFilter:['hidden','open','class']});
  }
  const ro=new ResizeObserver(sync);
  for(const el of [...guarded,get('stage'),get('effectsBoard')])if(el)ro.observe(el);
  const controller=new AbortController(),on=(target,event,fn)=>target?.addEventListener(event,fn,{signal:controller.signal});
  on(mode,'change',sync);on(get('still'),'change',sync);
  on(document,'visibilitychange',sync);
  on(w,'blur',()=>engine.cancel());
  on(w,'pagehide',()=>{asleep=true;sync()});
  on(w,'pageshow',()=>{asleep=false;sync()});
  for(const id of ['motionPref','motionToggle'])on(get(id),'change',e=>{motionOff=!e.target.checked;sync()});
  on(home,'transitionend',sync);
  const adapter=Object.freeze({canvas:engine.canvas,stats:engine.stats,
    configure(options){
      if(['off','low','medium'].includes(options.strength))strength=options.strength;
      if(typeof options.lite==='boolean')lite=options.lite;
      if(typeof options.reduced==='boolean')reduced=options.reduced;
      sync();
    },
    destroy(){
      if(ended)return;
      ended=true;observer.disconnect();ro.disconnect();controller.abort();style.remove();
      delete home.dataset.lightFx;engine.destroy();mounted.delete(home);
    }});
  mounted.set(home,adapter);sync();return adapter;
}
Object.assign(w.YulianParticles,{connect,ids});
})(window);
