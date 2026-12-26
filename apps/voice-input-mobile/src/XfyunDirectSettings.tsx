import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {AppState,Pressable,StyleSheet,Switch,Text,TextInput,View} from 'react-native';
import {validXfyunRevision,XFYUN_DIRECT_SETUP} from './asrRoute';
import type {XfyunDirectSettings as DirectChoice} from './storage';
import type {XfyunBridge} from './xfyunSocket';
import {xfyunCredentialField} from './xfyunStream';

const EMPTY=['','',''] as const;
const FIELDS=['AppID','APIKey','APISecret'] as const;

export function XfyunDirectSettings({native,direct,save,t}:{native:XfyunBridge;direct:DirectChoice;
 save:(choice:DirectChoice)=>boolean;t:(key:string)=>string}){
 const [revision,setRevision]=useState<string|null|undefined>();
 const [editing,setEditing]=useState(false);
 const [draft,setDraft]=useState<readonly string[]>(EMPTY);
 const [busy,setBusy]=useState(false);
 const [confirmRemove,setConfirmRemove]=useState(false);
 const [error,setError]=useState('');
 const configured=!!revision&&revision===direct.revision;
 // Only a successful change supersedes the initial read. Leaving this service
 // invalidates pending results before they can write the old choice back.
 const vaultVersion=useRef(0);
 useLayoutEffect(()=>{
  const version=vaultVersion.current;
  void native.status().then(value=>{
   if(version===vaultVersion.current)setRevision(validXfyunRevision(value)?value:null);
  },()=>{
   if(version===vaultVersion.current){setRevision(null);setError('无法读取讯飞凭据，请重新录入。')}
  });
  return ()=>{vaultVersion.current++};
 },[native]);
 useEffect(()=>{
  const subscription=AppState.addEventListener('change',state=>{
   if(state==='background'){setDraft(EMPTY);setEditing(false);setConfirmRemove(false)}
  });
  return ()=>subscription.remove();
 },[]);
 function clearForm(){setDraft(EMPTY);setEditing(false);setConfirmRemove(false);setError('')}
 function apply(next:DirectChoice){
  setError(save(next)?'':'设置保存失败');
 }
 async function updateCredentials(change:()=>Promise<string|null>,failure:string){
  const version=vaultVersion.current;
  setBusy(true);clearForm();
  const next=await change().catch(()=>undefined);
  if(version!==vaultVersion.current)return;
  setBusy(false);
  if(next===undefined){setError(failure);return}
  vaultVersion.current++;
  setRevision(next);apply({revision:next,authorized:false});
 }
 function saveCredentials(){
  if(busy)return;
  const [appId,apiKey,apiSecret]=draft.map(value=>value.trim());
  if(![appId,apiKey,apiSecret].every(xfyunCredentialField)){setError('请检查 AppID、APIKey 和 APISecret。');return}
  return updateCredentials(async()=>{
   const next=await native.save(appId,apiKey,apiSecret);
   if(!validXfyunRevision(next))throw Error();
   return next;
  },'无法保存讯飞凭据，请重试。');
 }
 function remove(){
  if(busy)return;
  if(!confirmRemove){setConfirmRemove(true);return}
  return updateCredentials(async()=>{await native.remove();return null},'无法移除讯飞凭据，请重试。');
 }
 function button(label:string,press:()=>void,disabled=busy){
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={press} style={[styles.button,disabled&&styles.disabled]}>
   <Text style={styles.buttonText}>{t(label)}</Text>
  </Pressable>;
 }
 const grant='允许录音直发讯飞';
 return <View style={styles.card} testID="xfyun-direct-settings">
  <Text style={styles.description}>{t('讯飞直连通过互联网把录音发给讯飞，边说边看字幕，无需家中电脑。')}</Text>
  <Text style={styles.description}>{t('单段最多 60 秒。要只存手机，请在「电脑连接」选「本地文稿」。')}</Text>
  <Text style={styles.description}>{t('使用开通了语音听写大模型 V2.0 的讯飞应用。凭据加密保存在这台手机上。')}</Text>
  <Text accessibilityLiveRegion="polite" testID="xfyun-direct-status" style={styles.description}>
   {t(busy||revision===undefined?'正在读取或更新讯飞凭据…':configured?direct.authorized?'讯飞直连已授权，录音时连接':'已保存讯飞凭据，尚未授权录音':revision?'本机已有讯飞凭据，选用后需重新授权':'讯飞直连尚未配置')}
  </Text>
  {configured&&<View style={styles.row}>
   <Text style={styles.field}>{t(grant)}</Text>
   <Switch accessibilityLabel={t(grant)} value={direct.authorized} disabled={busy||editing||confirmRemove}
    onValueChange={value=>{if(revision&&configured)apply({revision,authorized:value})}}/>
  </View>}
  {editing? <>
   {FIELDS.map((field,index)=><View key={field}>
    <Text style={styles.field}>{field}</Text>
    <TextInput accessibilityLabel={field} secureTextEntry autoCapitalize="none" autoCorrect={false}
     autoComplete="off" importantForAutofill="no" disableFullscreenUI maxLength={280} style={styles.input}
     value={draft[index]} onChangeText={value=>{setDraft(current=>current.map((old,i)=>index===i?value:old));setError('')}}/>
   </View>)}
   <View style={styles.actions}>{button('保存讯飞凭据',()=>void saveCredentials())}{button('取消',clearForm)}</View>
  </>:<View style={styles.actions}>
   {!configured&&revision&&button('使用已保存的讯飞凭据',()=>apply({revision,authorized:false}))}
   {!confirmRemove&&button(revision?'更换讯飞凭据':XFYUN_DIRECT_SETUP,()=>{clearForm();setEditing(true)},busy||revision===undefined)}
   {(revision||direct.revision||error)&&button(confirmRemove?'确认移除讯飞凭据':'移除讯飞凭据',()=>void remove())}
   {confirmRemove&&button('取消',clearForm)}
  </View>}
  {!!error&&<Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text>}
 </View>;
}
const styles=StyleSheet.create({
 card:{gap:8,paddingVertical:8},description:{fontSize:13,lineHeight:19,color:'#465950'},
 row:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10},
 field:{fontSize:14,color:'#233e34',flexShrink:1},
 input:{borderColor:'#718d81',borderWidth:1,borderRadius:7,minHeight:44,paddingHorizontal:8,color:'#233e34',marginTop:3},
 actions:{flexDirection:'row',flexWrap:'wrap',gap:6},
 button:{backgroundColor:'#e5efeb',borderRadius:7,minHeight:44,paddingHorizontal:9,paddingVertical:6,justifyContent:'center'},
 buttonText:{color:'#264e42',fontSize:13,fontWeight:'600'},disabled:{opacity:0.45},error:{color:'#95332c',fontSize:13},
});
