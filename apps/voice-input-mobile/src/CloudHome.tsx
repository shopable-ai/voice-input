import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {Animated, AppState, Easing, Image, Platform, StyleSheet, Text, View} from 'react-native';
import {art} from './cloudArtwork';
import type {Format} from './core';
import {formatLabel, translate, type Locale} from './i18n';
import {FAR_FORMATS, type useGestureRings} from './gestureRings';

const native = Platform.OS !== 'web';
const decoration = {pointerEvents:'none', accessible:false, 'aria-hidden':true,
  importantForAccessibility:'no-hide-descendants'} as const;

function useSkyMotion(enabled: boolean) {
  const [visible, setVisible] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => setVisible(state === 'active'));
    return () => sub.remove();
  }, []);
  return visible && enabled;
}

// Only transforms animate. A change of gesture never starts a new clock.
function useCycle(run: boolean, duration: number, oscillate = false) {
  const phase = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!run) return;
    const timing = (toValue: number) => Animated.timing(phase, {
      toValue, duration, useNativeDriver:native, isInteraction:false,
      easing:oscillate ? Easing.inOut(Easing.sin) : Easing.linear,
    });
    const loop = Animated.loop(oscillate ? Animated.sequence([timing(1),timing(0)]) : timing(1));
    loop.start();
    return () => {loop.stop(); phase.setValue(0);};
  }, [phase, run, duration, oscillate]);
  return phase;
}
const range = <T extends number|string>(value:Animated.Value, a:T, b:T) =>
  value.interpolate({inputRange:[0,1],outputRange:[a,b]});

export function CloudSky({run:enabled}:{run:boolean}) {
  const run = useSkyMotion(enabled);
  const [frame, setFrame] = useState({width:0,height:0});
  const far = useCycle(run,18000,true), near = useCycle(run,14000,true), sun = useCycle(run,8000,true);
  // Match the preview's 27% horizontal cover anchor, including split mode.
  const width = Math.max(frame.width, frame.height*941/1672), height = width*1672/941;
  const rays = 1.65*width;
  return <View {...decoration} style={s.sky} onLayout={e=>setFrame(e.nativeEvent.layout)}>
    <View style={{width,height,left:(frame.width-width)*.27,top:(frame.height-height)/2}}>
      <Image source={art.dawn} fadeDuration={0} style={s.fill}/>
      <Image source={require('../assets/cloudsea/shade.png')} resizeMode="stretch" style={s.fill}/>
      <Animated.Image source={require('../assets/cloudsea/rays.png')} style={{position:'absolute',width:rays,height:rays,
        left:width*.10-rays/2,top:height*.758-rays/2,transform:[{rotate:range(sun,'-7deg','6deg')}]}}/>
      <Animated.Image source={art.far} resizeMode="stretch" style={[s.mist,{top:'73%',height:'13%',opacity:.5,
        transform:[{translateX:range(far,-width*.176,width*.176)}]}]}/>
      <Animated.Image source={art.near} resizeMode="stretch" style={[s.mist,{top:'79%',height:'20%',opacity:.64,
        transform:[{translateX:range(near,width*.272,-width*.272)}]}]}/>
    </View>
  </View>;
}

const bodies = [
  [require('../assets/cloudsea/gold.png'),34,.45,0],
  [require('../assets/cloudsea/ember.png'),203,.45,0],
  [require('../assets/cloudsea/peach.png'),-41,.45,0],
  [require('../assets/cloudsea/indigo.png'),139,.378,1],
  [require('../assets/cloudsea/ice.png'),67,.278,2],
] as const;

function Planets({size,run:enabled,dim}:{size:number;run:boolean;dim:boolean}) {
  const run = useSkyMotion(enabled);
  const phases = [useCycle(run,54000), useCycle(run,41600), useCycle(run,26000)];
  const d = size*.17;
  return <View style={[StyleSheet.absoluteFill,{opacity:dim?.33:1}]}>
    {bodies.map(([image,angle,radius,i],index) => {
      const phase=phases[i], radians=angle*Math.PI/180;
      return <Animated.View key={index} style={[StyleSheet.absoluteFill,{transform:[{rotate:range(phase,'0deg','360deg')}]}]}>
        <Animated.Image source={image} style={{position:'absolute',width:d,height:d,
          left:size*(.5+radius*Math.sin(radians))-d/2,top:size*(.5-radius*Math.cos(radians))-d/2,
          transform:[{rotate:range(phase,'0deg','-360deg')}]}}/>
      </Animated.View>;
    })}
  </View>;
}

// The archived 37×22 SVG uses eight rounded rectangles. Native transforms
// keep their hit area fixed. These are state indicators, never audio samples.
const bars=[3,7,12,6,19,11,6,3];
function cyclePath(offset:number,reverse:boolean,stops:number[],values:number[]){
  const at=(v:number)=>((v%1)+1)%1;
  const sample=(v:number)=>{
    const x=at((reverse?-1:1)*v+offset);
    const i=stops.findIndex(t=>t>x)-1;
    const t=(x-stops[i])/(stops[i+1]-stops[i]);
    return values[i]+(values[i+1]-values[i])*(1-Math.cos(Math.PI*t))/2;
  };
  const inputRange=Array.from({length:33},(_,i)=>i/32);
  return {inputRange,outputRange:inputRange.map(sample)};
}
export function VoiceMark({width=30,run,live=false,inside=false}:{width?:number;run:boolean;live?:boolean;inside?:boolean}) {
  const clock=useCycle(useSkyMotion(run),live?1240:1920);
  const tracks=React.useMemo(()=>bars.map((height,i)=>{
    const edge=i===0||i===7;
    const curve=(low:number,high:number)=>clock.interpolate(cyclePath(live?i*.09/1.24:-i/8,false,[0,.5,1],[low,high,low]));
    return {height:height*(inside?Math.min(1.9,width/25):1),opacity:live?curve(1,.44):curve(.76,1),
      scaleY:live?curve(1,.42):curve(edge?1:.56,edge?1.7:1.1)};
  }),[clock,live,inside,width]);
  return <View {...decoration} testID={inside?'cloud-recording-mic':'cloud-wave'} style={{width,height:inside?width:22,flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
    {tracks.map(({height,opacity,scaleY},i)=>
      <Animated.View key={i} testID={(inside?'core-bar-':'wave-bar-')+i} style={{height,width:inside?Math.min(3,width/12):2,borderRadius:3,
       backgroundColor:'#fff',opacity:run?opacity:1,transform:[{scaleY:run?scaleY:1}]}}/>)}
  </View>;
}

const sparks=[[21,50,12],[69,75,13],[34,25,9],[80,36,10],[36,77,10],[63,21,9],
 [24,67,6],[76,56,7],[50,82,6],[23,36,5],[49,18,6],[72,25,4],[16,59,5],[82,67,5]];
// Five independent periods and alternating paths from Cloud V3's #sparks.
const SparkGroup=React.memo(function SparkGroup({group,knob,run}:{group:number;knob:number;run:boolean}){
  const period=3000+group*530;
  const clock=useCycle(run,period);
  const tracks=React.useMemo(()=>sparks.map(([x,y,w],i)=>{
    if(i%5!==group)return null;
    const side=knob*w/100;
    const drift=(...values:number[])=>clock.interpolate(cyclePath((1200+i*1810)/period,i%2===1,[0,.35,.68,.99,1],values));
    const opacity=drift(0,1,.8,0,0);
    const transform=[{translateX:drift(-.15*side,.05*side,-.05*side,.02*side,-.15*side)},
      {translateY:drift(.55*side,0,-.36*side,-.80*side,.55*side)},{scale:drift(.4,1.04,.83,.36,.4)}];
    return <Animated.Text key={i} testID={'orb-spark-'+i} allowFontScaling={false} style={[s.star,{left:knob*x/100-side,top:knob*y/100-side,
      width:2*side,height:2*side,lineHeight:Math.round(2*side),textAlign:'center',includeFontPadding:false,fontSize:side,
      color:i%2?'#ccf6ff':'#fff5d3',opacity:run?opacity:.78,transform:run?transform:[]} ]}>✦</Animated.Text>;
  }),[clock,group,knob,period,run]);
  return <>{tracks}</>;
});

export function RecordingClock({label}:{label:string}) {
  // UI elapsed time while the controller reports recording. No simulated levels or ASR timer.
  const start=useRef(Date.now());
  const [seconds,setSeconds]=useState(0);
  useEffect(()=>{
    const timer=setInterval(()=>setSeconds(Math.max(0,Math.floor((Date.now()-start.current)/1000))),500);
    return ()=>clearInterval(timer);
  },[]);
  const pad=(n:number)=>String(n).padStart(2,'0');
  return <Text testID="cloud-clock" style={s.clock}><Text style={{color:'#ff987f'}}>● </Text>
    {label}　{pad(Math.floor(seconds/60))}:{pad(seconds%60)}</Text>;
}

// Positions are drawing coordinates from cloud.css. The actual input surface,
// downThreshold and hysteresis stay in App and voice-input-core.
const nodes:ReadonlyArray<[Format,number,number,string?]> = [
  ['cancel',0,-.33,'↑'],['list',-.24,-.25,'↖'],['todo',.24,-.25,'↗'],
  ['h1',-.41,0],['h2',-.30,0],['h3',.30,0],['h4',.41,0],
  ['quote',-.24,.25,'↙'],['bold',.24,.25,'↘'],['nl',0,.285],['nn',0,.385],
];
type BoardProps = {
  size:number; full:boolean; candidate:Format; guide:boolean; active:boolean;
  practice:boolean; handsFree:boolean; recording:boolean; locale:Locale;
  rings:ReturnType<typeof useGestureRings>; run:boolean;
};
export function CloudBoard({size,full,candidate,guide,active,practice,handsFree,recording,locale,rings,run}:BoardProps) {
  const [intro,setIntro]=useState(true);
  useEffect(()=>{
    if(active){setIntro(false);return;}
    const timer=setTimeout(()=>setIntro(false),1000);
    return ()=>clearTimeout(timer);
  },[active]);
  const selected=active&&candidate!=='plain';
  const show=guide&&!handsFree&&(intro||active);
  // Keep all eleven guides mounted during a hold. One interruptible opacity
  // track follows center vs. selection, never the raw vector or a sector ID.
  // A picked label, the fan and the live status always bypass this transition.
  const hints=useRef(new Animated.Value(0)).current;
  useLayoutEffect(()=>{
    const toValue=show&&!selected?1:0;
    if(!show||rings.reducedMotion){
      hints.setValue(toValue);
      return;
    }
    const fade=Animated.timing(hints,{toValue,duration:toValue?140:120,
      easing:Easing.inOut(Easing.cubic),useNativeDriver:native,isInteraction:false});
    fade.start();
    return ()=>fade.stop();
  },[hints,show,selected,rings.reducedMotion]);
  const compact=!full||size<310;
  const circle=(ratio:number)=>({width:size*ratio,height:size*ratio,left:size*(1-ratio)/2,top:size*(1-ratio)/2,borderRadius:size*ratio/2});
  // V3 preview.css #hold: scale once per press, around a fixed center. A
  // reversal interrupts the current scale instead of resetting it. Direction
  // feedback belongs to the fan, rings and labels, never to the hit target.
  const knob=size*.4;
  const scale=useRef(new Animated.Value(1)).current;
  const live=active||recording;
  const sparkMotion=useSkyMotion(run&&!rings.reducedMotion);
  useLayoutEffect(()=>{
    if(rings.reducedMotion){scale.setValue(1);return;}
    const change=Animated.timing(scale,{toValue:live?.84:1,duration:live?140:380,
      easing:live?Easing.out(Easing.ease):Easing.bezier(.22,1.7,.38,1),
      useNativeDriver:native,isInteraction:false});
    change.start();
    return ()=>change.stop();
  },[scale,live,rings.reducedMotion]);
  const cancel=selected&&candidate==='cancel';
  // The guide layer may still have zero native opacity after a sector
  // change. Keep one opaque selection host outside it for the entire drag.
  let selection: React.ReactElement | null = null;
  const guides=nodes.map(([format,x,initialY,arrow])=>{
    const picked=selected&&candidate===format;
    if (!show) return null;
    const y=compact&&x===0?(format==='nl'?.27:format==='nn'?.395:-.39):initialY;
    const far=FAR_FORMATS.has(format);
    const text=format==='cancel'?translate(locale,practice?'归中':'取消'):formatLabel(locale,format);
    const width=size*(format.startsWith('h')?.18:x===0?.48:.38);
    const height=Math.max(16,Math.min(28,.095*size));
    const distance=Math.hypot(x,y)*size;
    const fontSize=Math.max(10,Math.min(far?13:15,Math.floor(size*.047)-(far?1:0)));

    const lineHeight=Math.ceil(fontSize*1.35);
    const label=arrow?(x>0?text+' '+arrow:arrow+' '+text):text;
    const box=(w:number,h:number)=>({width:w,height:h,top:size*(.5+y)-h/2,left:size*(.5+x)-w/2});
    if(picked){
      // Leave room for padding even on a shallow split. The selected
      // label may use the surrounding empty space, never the hit surface.
      const w=Math.max(width,Math.min(140,10+label.length*fontSize));
      selection=<>
        <View style={[StyleSheet.absoluteFill,{transform:[{rotate:Math.atan2(y,x)+'rad'}]}]}>
          <Image source={require('../assets/cloudsea/fan.png')} style={{position:'absolute',left:size/2,
            top:size/2-distance*.29,width:distance*1.16,height:distance*.58,tintColor:cancel?'#ff847e':'#ffe1a9'}}/>
        </View>
        <View testID={'anchor-'+format} collapsable={false} style={[s.node,box(w,Math.max(height,lineHeight+4))]}>
          <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit
            style={[s.label,{fontSize,lineHeight},s.chosen,cancel&&s.cancel]}>{label}</Text>
        </View>
      </>;
    }
    return <Animated.View key={format} testID={selected?undefined:'anchor-'+format}
      style={[s.node,box(width,height),{opacity:hints},picked&&{display:'none'}]}>
      <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit
        style={[s.label,{fontSize,lineHeight}]}>{label}</Text>
    </Animated.View>;
  });
  return <View {...decoration} testID="gesture-board" collapsable={false} style={{width:size,height:size}}>
    {!native&&<style href="voice-gesture-reduced-motion" precedence="default">{'@media (prefers-reduced-motion:reduce){#voice-inner-ring,#voice-outer-ring{transform:none!important}}'}</style>}
    <Animated.View nativeID={!native?'voice-outer-ring':undefined} testID="gesture-outer-ring"
      style={[StyleSheet.absoluteFill,{transform:[{scale:rings.outer}]}]}>
      <Image source={require('../assets/cloudsea/orbit.png')} style={s.fill}/>
      <View style={[s.ring,circle(.756),{borderStyle:'dashed',borderColor:'#e4e4ff55'}]}/>
    </Animated.View>
    <Animated.View nativeID={!native?'voice-inner-ring':undefined} testID="gesture-inner-ring"
      style={[s.ring,circle(.556),{transform:[{scale:rings.inner}]}]}/>
    <View style={[s.ring,circle(.425)]}/>
    <Planets size={size} run={run} dim={show||selected}/>
    {guides}
    {selection}
    <Animated.View style={[s.knob,{width:knob,height:knob,left:(size-knob)/2,top:(size-knob)/2,transform:[{scale}]}]}>
      <View testID="gesture-handle" style={s.fill}>
        <Image source={art.orb} fadeDuration={0} style={{width:'122.4%',height:'122.4%',left:'-11.2%',top:'-11.2%'}}/>
      </View>
      <View style={[s.fill,{opacity:live?.78:1,overflow:'hidden',borderRadius:knob/2}]}>
        {[0,1,2,3,4].map(group=><SparkGroup key={group} group={group} knob={knob} run={sparkMotion}/>)}
      </View>
      {handsFree?<View testID="cloud-stop" style={[s.stop,{width:knob*.19,height:knob*.19}]}/>:
       recording?<VoiceMark inside live run={sparkMotion} width={Math.min(52,knob*.42)}/>:
       <Image testID="cloud-mic" source={require('../assets/cloudsea/mic.png')} style={{width:'28%',height:'28%',tintColor:'#fff'}}/>}
    </Animated.View>
  </View>;
}

const shadow={textShadowColor:'#061532',textShadowRadius:6,textShadowOffset:{width:0,height:1}};
const s=StyleSheet.create({
  sky:{position:'absolute',top:0,bottom:0,left:0,right:0,overflow:'hidden',backgroundColor:'#102144'},
  fill:{position:'absolute',width:'100%',height:'100%'},
  mist:{position:'absolute',width:'160%',left:'-30%'},
  ring:{position:'absolute',borderWidth:1,borderColor:'#e4e4ff55'},
  node:{position:'absolute',alignItems:'center',justifyContent:'center',zIndex:3},
  label:{...shadow,textAlign:'center',fontWeight:'700',color:'#fff',maxWidth:'100%',includeFontPadding:false},
  chosen:{backgroundColor:'#ffe1a9',color:'#382418',textShadowRadius:0,textShadowColor:'transparent',textShadowOffset:{width:0,height:0},
    paddingHorizontal:5,paddingVertical:2,borderRadius:16,overflow:'hidden',boxShadow:'0 0 16px #ffb85199'},
  cancel:{backgroundColor:'#993b4b',color:'#fff',boxShadow:'0 0 16px #ff785faa'},
  knob:{position:'absolute',alignItems:'center',justifyContent:'center',zIndex:2},
  star:{position:'absolute',textShadowRadius:4,textShadowColor:'#fff',lineHeight:16},
  stop:{backgroundColor:'#fff',borderRadius:4},
  clock:{...shadow,color:'#fff',fontSize:14,lineHeight:21,fontVariant:['tabular-nums'],fontWeight:'600'},
});
