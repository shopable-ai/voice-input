import React,{useLayoutEffect,useRef,useState} from 'react';
import {Platform,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {focusRefinementControl} from './nativeTextModel';
import type {NativeReviewSegment} from './nativeReviewStore';
import type {SegmentConsent,useNativeSegmentReview} from './useNativeSegmentReview';

type Props={row:NativeReviewSegment;t:(key:string)=>string;language:string;pendingWrites:boolean;
 scrollRef:React.RefObject<React.ComponentRef<typeof ScrollView>|null>;
 actions:ReturnType<typeof useNativeSegmentReview>;refresh:()=>void;onSettings:()=>void;onCopy:(text:string)=>void;onClose:()=>void};

export function NativeSegmentReview({row,t,language,actions,scrollRef,pendingWrites,refresh,onSettings,onCopy,onClose}:Props){
 const [consent,setConsent]=useState<SegmentConsent>();
 const lookup=useRef<AbortController|null>(null),choosing=useRef(false);
 const heading=useRef<React.ComponentRef<typeof Text>>(null),previousState=useRef('');
 const {prepare}=actions;
 const status=row.choice?undefined:actions.statuses[row.id];
 const suggestion=row.review?.suggestionText;
 const changed=!!suggestion&&suggestion!==row.rawText;
 const canRequest=!!row.range&&!row.choice&&!row.review&&!status?.busy&&row.rawText.length<=12000;
 const mode=row.choice?'choice':row.review?'review':status?.busy?'working':consent?'consent':status?.message||!row.range?'error':'starting';
 useLayoutEffect(()=>{
  if(mode===previousState.current||mode==='starting')return;
  previousState.current=mode;
  scrollRef.current?.scrollTo({y:0,animated:false});
  const timer=setTimeout(()=>{
   if(!heading.current)return;
   if(Platform.OS==='web'){
    const element=heading.current as unknown as HTMLElement;
    element.tabIndex=-1;element.focus({preventScroll:true});
   }
   else focusRefinementControl(heading.current);
  },240);
  return()=>clearTimeout(timer);
 },[mode,scrollRef]);
 useLayoutEffect(()=>{
  if(canRequest&&!status?.message)retry();
  return()=>lookup.current?.abort();
 // Opening this panel starts only a registration lookup. Each explicit retry has its own lookup.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 function retry(){
  if(lookup.current&&!lookup.current.signal.aborted)return;
  const controller=new AbortController();
  lookup.current=controller;
  void prepare(row,controller.signal,refresh).then(value=>{
   if(!controller.signal.aborted)setConsent(value);
   if(!value&&lookup.current===controller)lookup.current=null;
  });
 }
 const button=(label:string,onPress:()=>void,testID?:string)=>
  <Pressable accessibilityRole="button" accessibilityLanguage={language} testID={testID} onPress={onPress}
   style={({pressed})=>[styles.button,pressed&&styles.pressed]}><Text style={styles.link}>{t(label)}</Text></Pressable>;
 const textBlock=(label:string,text:string)=><View style={styles.block}><Text accessibilityRole="header" style={styles.sub}>{t(label)}</Text>
  <Text selectable style={styles.text}>{text}</Text></View>;
 const choose=(choice:'raw'|'suggestion')=>{
  if(choosing.current)return;
  choosing.current=true;
  if(actions.choose(row,choice,refresh))onClose();
  else choosing.current=false;
 };
 return <View style={styles.group} testID="native-segment-review" accessibilityLanguage={language}>
  <Text ref={heading} accessible accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.sub}>
   {t('第 {number} 段').replace('{number}',String(row.sequence))}{' · '}{t(consent?'单次授权':row.choice==='raw'?'已保留原文':row.choice==='suggestion'?'已采用 AI 建议':row.review?'审阅建议':status?.busy?'正在修复':status?.message?'修复状态':'原始转写')}
  </Text>
  {consent&&<Text style={styles.text}>{t('仅发送以下原始转写。收到建议后，由你决定是否采用。')}</Text>}
  {textBlock('原始转写',row.rawText)}
  {consent&&<>
   {textBlock('发送到',consent.endpoint)}
   {textBlock('模型 ID',consent.model)}
   {textBlock('数据保留与处理政策',consent.policy)}
   <View style={styles.actions}>
    {button('授权修复本段',()=>{setConsent(undefined);consent.confirm();lookup.current=null},'native-review-authorize')}
    {button('取消',onClose,'native-review-dismiss-consent')}
   </View>
  </>}
  {!consent&&<>
   {changed&&textBlock('AI 建议',suggestion)}
   {changed&&row.review?.aiChanges.map((change,index)=>{
    const label=change.from?(change.to?'将「{from}」改为「{to}」':'删除「{from}」'):'添加「{to}」';
    const display=t(label).replace(/\{(from|to)\}/g,(_,key:'from'|'to')=>change[key]);
    return <Text key={index} selectable style={[styles.text,styles.change]}>{display}</Text>;
   })}
   {row.review&&!changed&&<Text style={styles.sub}>{t(row.review.uncertain.length?'有待确认内容，未擅自修改':'模型建议保留原文')}</Text>}
   {!status?.busy&&!!status?.message&&<Text accessibilityLiveRegion="polite" style={styles.sub}>{t(status.message)}</Text>}
   {changed&&!row.choice&&!row.canAdopt&&<Text accessibilityLiveRegion="polite" style={styles.sub}>{t(pendingWrites?'录音写入后可采用建议。':'文稿已变化，仍可复制原文')}</Text>}
   {!row.range&&!row.choice&&!row.review&&<Text style={styles.sub}>{t('文稿已变化，仍可复制原文')}</Text>}
   {!row.choice&&!row.review&&row.rawText.length>12000&&<Text style={styles.sub}>{t('本段过长，请保留原文。')}</Text>}
   <View style={styles.actions}>
    {canRequest&&!!status?.message&&!status.settings&&button('重新授权并修复',retry,'native-review-request')}
    {status?.busy&&button('取消本段修复',()=>actions.cancel(row.id),'native-review-cancel')}
    {status?.settings&&button('打开文本服务设置',onSettings,'native-review-settings')}
    {changed&&!row.choice&&row.canAdopt&&button('采用 AI 建议',()=>choose('suggestion'),'native-review-adopt')}
    {!row.choice&&(!!row.review||!!status?.message||!row.range||row.rawText.length>12000)&&button('保留原文',()=>choose('raw'),'native-review-keep')}
    {button('复制原文',()=>onCopy(row.rawText),'native-review-copy')}
   </View>
  </>}
 </View>;
}

const styles=StyleSheet.create({
 group:{gap:10},actions:{flexDirection:'row',flexWrap:'wrap',gap:8},
 button:{minHeight:44,maxWidth:'100%',justifyContent:'center',borderWidth:1,borderColor:'#c7ded4',borderRadius:7,paddingHorizontal:10,paddingVertical:6},
 pressed:{backgroundColor:'#e7f1ed'},
 block:{borderWidth:1,borderColor:'#e0e9e4',borderRadius:8,padding:10,gap:4},
 sub:{fontSize:14,fontWeight:'600',color:'#344f44'},text:{fontSize:15,color:'#203b32'},link:{color:'#115f52',fontWeight:'600',flexShrink:1},
 change:{borderLeftWidth:3,borderLeftColor:'#7fae9c',paddingLeft:10},
});
