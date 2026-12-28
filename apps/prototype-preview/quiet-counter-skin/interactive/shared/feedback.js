'use strict';
// Simulation only. Audio belongs to the voice tray, never the photograph.
const gestureFeedback=(()=>{
  const mode=()=>$('interaction').value;
  const call=document.getElementById('meow07');
  let context,wood,glass,voice,timer,pending,version=0,pressVersion=0;
  function stop(moving=false){
    if(!moving)pressVersion++;
    version++;clearTimeout(timer);pending=null;
    if(!call.paused){call.pause();call.currentTime=0}
    if(voice&&!(moving&&voice.press)){
      const {node,gain}=voice,t=context.currentTime;
      gain.gain.cancelScheduledValues(t);gain.gain.setValueAtTime(gain.gain.value,t);
      gain.gain.linearRampToValueAtTime(0,t+.009);node.stop(t+.011);voice=null;
    }
  }
  function prepare(){
    if(mode()==='off'||mode()==='meow'||document.hidden)return;
    if(!context||context.state==='closed'){
      context=new (window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'});
      wood=glass=null;
    }
    if(context.state!=='running')context.resume().catch(unavailable);
    if(mode()==='wood'&&!wood){
      const bytes=Uint8Array.from(atob(voiceWood),ch=>ch.charCodeAt(0));
      wood=context.decodeAudioData(bytes.buffer).catch(()=>{wood=null;return null});
    }
    if(mode()==='waterglass'&&!glass)glass=createWaterGlass(context);
  }
  function unavailable(){$('feedbackHint').textContent='声音暂不可用，可继续模拟听写。'}
  async function play(format,demo=false){
    clearTimeout(timer);pending=null;
    // An immediate drag may change the command while the initial sample decodes.
    const press=format==='press';
    const key=mode(),id=press?pressVersion:version,at=performance.now();
    if(document.hidden||key==='off')return;
    try{
      if(key==='meow'){
        call.volume=demo?1:.25;call.currentTime=0;await call.play();return;
      }
      prepare();
      if(context.state!=='running')await context.resume();
      const far=VoiceGesture.FAR.has(format),isWood=key==='wood';
      const buffer=isWood?await wood:glass(null,far?1:0);
      if(id!==(press?pressVersion:version)||document.hidden||mode()!==key||(!press&&performance.now()-at>200))return;
      if(!buffer)return unavailable();
      const node=context.createBufferSource(),gain=context.createGain(),t=context.currentTime;
      const duration=isWood?(far ? .115 : .085):.165;
      const level=(isWood ? .48 : .25)*(demo?1.25:1);
      node.buffer=buffer;
      node.playbackRate.value=isWood&&far?1.18:1;
      gain.gain.setValueAtTime(level,t);
      gain.gain.setValueAtTime(level,t+duration*.42);
      gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
      node.connect(gain).connect(context.destination);
      node.onended=()=>{node.disconnect();gain.disconnect();if(voice?.node===node)voice=null};
      node.start(t);node.stop(t+duration);voice={node,gain,press};
    }catch{if(id===version)unavailable()}
  }
  return (event,format)=>{
    try{
      if(event==='release'){
        // A quick release confirms a pending match once. A settled match never repeats.
        if(pending)play(pending);
        return;
      }
      stop(event==='move');
      if(event==='configure'&&mode()==='meow'&&!call.readyState){call.preload='auto';call.load()}
      if(event==='configure'||event==='silence'||mode()==='off'||document.hidden)return;
      if(event==='demo')return play('nl',true);
      if(event==='start'){
        if(mode()==='wood')return play('press');
        if(capture?.pointer!=null)prepare();
        return;
      }
      if(event!=='move'||format==='plain'||format==='cancel'||VoiceGesture.SECTOR[format]==null)return;
      // Suppress formats crossed on the way to a farther tier. A held sector is silent.
      pending=format;
      timer=setTimeout(()=>{
        if(capture?.format===format&&format===pending)play(format);
      },55);
    }catch{unavailable()}
  };
})();
