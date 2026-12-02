import React, {useLayoutEffect,useRef,useState} from 'react';
import {Platform,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import {formatLabel,type Locale} from '../i18n';
import {renderAppend,type Format} from '../core';
import type {Choice,SegmentSnapshot} from './segmentStore';

export type TrialSegment={id:string;sequence:number;snapshot:SegmentSnapshot;choice:Choice|null;status:'PENDING'|'COMMITTED'};

type ButtonNode=React.ComponentRef<typeof View>;

export function CandidateReview({rows,locale,t,available,enabled,warm,fixture,scrollRef,onToggle,onSubmit,working,onCancel,onChoose,onCopy,onRestore,restoreId}: {
 rows:TrialSegment[];locale:Locale;t:(key:string)=>string;available:boolean;enabled:boolean;warm:'idle'|'starting'|'ready'|'failed';fixture:boolean;
 scrollRef:React.RefObject<React.ComponentRef<typeof ScrollView>|null>;
 onToggle:()=>void;onSubmit:(text:string,format:Exclude<Format,'cancel'>)=>boolean;working:(id:string)=>boolean;
 onCancel:(id:string)=>void;onChoose:(row:TrialSegment,choice:Choice)=>void;onCopy:(text:string)=>void;
 onRestore?:(id:string)=>void;
 restoreId?:string|null;
}){
 const [selected,setSelected]=useState<string|null>(null),[input,setInput]=useState('');
 const row=rows.find(item=>item.id===selected);
 const lastOpened=useRef<string|null>(null),backButton=useRef<ButtonNode>(null),rowButton=useRef<ButtonNode>(null);
 useLayoutEffect(()=>{
  if(selected)scrollRef.current?.scrollTo({y:0,animated:false});
  if(Platform.OS!=='web')return;
  const target=selected?backButton.current:rowButton.current;
  (target as unknown as HTMLElement|null)?.focus({preventScroll:!!selected});
 },[selected,scrollRef]);
 function status(item:TrialSegment){
  if(item.status==='COMMITTED')return '已写入';
  if(item.choice)return '等待前段写入';
  if(working(item.id))return '正在修复';
  const result=item.snapshot.review?.review;
  if(result?.status==='model-kept')return '模型建议保留原文';
  return result?.suggestionText?'待审阅':'可采用原文或词库结果';
 }
 const button=(key:string,press:()=>void,testID?:string,ref?:React.Ref<ButtonNode>)=>
  <Pressable key={testID??key} ref={ref} testID={testID} accessibilityRole="button" onPress={press} style={styles.button}><Text style={styles.link}>{t(key)}</Text></Pressable>;
 const block=(label:string,value:string)=>
  <View style={styles.block}><Text style={styles.sub}>{t(label)}</Text><Text selectable style={styles.text}>{value}</Text></View>;
 if(row){
  const s=row.snapshot,review=s.review?.review;
  const suggestion=review?.suggestionText;
  return <View testID="trial-review" style={styles.group}>
   <View style={styles.actions}>{button('返回语音段',()=>setSelected(null),undefined,backButton)}</View>
   <Text testID="trial-review-state" style={styles.sub}>{formatLabel(locale,s.context.identity.formatIntent)} · {t(status(row))}</Text>
   {block('原始转写',s.rawText)}
   {review&&review.localText!==s.rawText&&block('本地结果',review.localText)}
   {suggestion&&block('AI 建议',suggestion)}
   {review&&[...review.localChanges,...review.aiChanges].map((change,i)=><Text key={i} selectable style={styles.text}>
    <Text style={styles.removed}>{change.from}</Text>{' → '}<Text style={styles.added}>{change.to||t('删除')}</Text>
   </Text>)}
   {row.status==='COMMITTED'&&s.final&&<>
    {block('采用文本',s.final.finalText)}{block('Markdown',s.final.renderedText)}
   </>}
   {row.status==='PENDING'&&!row.choice&&<View style={styles.actions}>
    {button('采用原文并写入',()=>onChoose(row,'raw'),'trial-choice-raw')}
    {review&&review.localText!==s.rawText&&s.review?.allowed.includes('local')&&button('采用本地结果并写入',()=>onChoose(row,'local'),'trial-choice-local')}
    {suggestion&&s.review?.allowed.includes('suggestion')&&button('采用 AI 建议并写入',()=>onChoose(row,'suggestion'),'trial-choice-suggestion')}
    {working(row.id)&&button('取消本段修复',()=>onCancel(row.id),'trial-cancel-refinement')}
   </View>}
   {row.status==='PENDING'&&row.choice&&block('Markdown',renderAppend('',s.context.identity.formatIntent,row.choice==='local'?review!.localText:row.choice==='suggestion'?suggestion!:s.rawText))}
   <View style={styles.actions}>
    {button('复制原文',()=>onCopy(s.rawText))}
    {onRestore&&row.id===restoreId&&s.final?.finalText!==s.rawText&&button('恢复到原文',()=>onRestore(row.id),'trial-restore-original')}
   </View>
  </View>;
 }
 return <View testID="trial-segments" style={styles.group}>
  {available&&<>
   <Text style={styles.text}>{t('授权后，本次页面的终稿和可选修改发送至 Mac96 上的 Qwen 2.5 1.5B。只在本地文稿中手动采用。')}</Text>
   <View style={styles.actions}>{button(enabled?'撤回文字授权':'授权本次网页试用',onToggle,'trial-authorization')}</View>
   {enabled&&warm!=='idle'&&<Text testID="trial-warm-status" style={styles.sub}>{t(warm==='ready'?'模型已预热':warm==='starting'?'正在预热模型…':'预热未完成，可使用原文')}</Text>}
  </>}
  {fixture&&enabled&&<View style={styles.block}>
   <TextInput testID="trial-fixture-text" accessibilityLabel={t('合成终稿')} value={input} multiline onChangeText={setInput} style={styles.input} maxLength={12000}/>
   <View style={styles.actions}>{button('提交合成终稿',()=>{if(onSubmit(input,'plain'))setInput('')},'trial-fixture-submit')}</View>
  </View>}
  {rows.length===0&&<Text style={styles.sub}>{t('暂无语音段')}</Text>}
  {rows.map(item=><Pressable key={item.id} ref={lastOpened.current===item.id?rowButton:undefined} testID={'trial-segment-'+item.sequence} accessibilityRole="button" onPress={()=>{lastOpened.current=item.id;setSelected(item.id)}} style={styles.row}>
   <Text testID={'trial-segment-state-'+item.sequence} style={styles.sub}>{item.sequence} · {t(status(item))}</Text>
   <Text numberOfLines={1} style={styles.text}>{item.snapshot.rawText}</Text>
  </Pressable>)}
 </View>;
}

const styles=StyleSheet.create({
 group:{gap:10},actions:{flexDirection:'row',flexWrap:'wrap',gap:6},
 row:{minHeight:54,justifyContent:'center',borderBottomWidth:1,borderColor:'#e0e9e4',paddingVertical:7},
 button:{minHeight:44,maxWidth:'100%',justifyContent:'center',borderWidth:1,borderColor:'#c7ded4',borderRadius:7,paddingHorizontal:10,paddingVertical:6},
 block:{borderWidth:1,borderColor:'#e0e9e4',borderRadius:8,padding:10,gap:4},
 sub:{fontSize:12,color:'#516b62'},text:{color:'#203b32',fontSize:14,lineHeight:21},link:{color:'#115f52',fontWeight:'600'},
 removed:{color:'#953c33',textDecorationLine:'line-through'},added:{color:'#16734e'},
 input:{minHeight:54,padding:8,borderWidth:1,borderColor:'#c7ded4',borderRadius:6,color:'#203b32'},
});
