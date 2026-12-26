import React, {useEffect, useState} from 'react';
import { AppState, Platform } from 'react-native';
import { feedbackAudioHint, readFeedbackAudioBlock } from './voiceFeedback';
import { Pressable, StyleSheet, Text, View } from 'react-native';

type Props = {
  t: (key: string) => string;
  local: boolean;
  paired: boolean;
  computer?: string;
  problem?: string;
  mode: 'panel' | 'focused' | 'review';
  disabled: boolean;
  onSelect: (computer: boolean) => void;
  recognition: string;
  permission: boolean;
  sounds: boolean;
  onSettings?: (section: 'voice' | 'preferences') => void;
};

// This controls the destination of future captures. It must never send the open draft.
export function InputDestination({t, local, paired, computer, problem, mode, disabled, onSelect, recognition, permission, sounds, onSettings}: Props) {
  const [audioBlock,setAudioBlock]=useState<ReturnType<typeof readFeedbackAudioBlock>>(null);
  useEffect(()=>{
    if (!onSettings || !sounds || Platform.OS!=='android') return;
    const check=()=>{ if (AppState.currentState==='active') setAudioBlock(readFeedbackAudioBlock()); };
    check();
    const timer=setInterval(check,1000);
    return ()=>clearInterval(timer);
  },[!!onSettings,sounds]);
  function setting(label:string, value:string, section:'voice'|'preferences') {
    return <Pressable accessibilityRole="button" onPress={()=>onSettings?.(section)} style={styles.setting}>
      <Text style={styles.link}>{t(label)}</Text>
      <Text style={styles.value}>{t(value)}</Text>
      <Text aria-hidden style={styles.link}>›</Text>
    </Pressable>;
  }
  const remoteNote = problem || (mode === 'panel' ? '松手或点「停止」后，本段自动发送到电脑。请在 OpenDesk 的「面板文稿」中查看。'
    : mode === 'focused' ? '起录时检查电脑光标。终稿写入同一输入框。' : '录完后核对本段，再发送到电脑。');
  function choice(remote: boolean, title: string, detail: string) {
    const selected = remote ? paired && !local : local;
    return <Pressable testID={remote ? 'destination-computer' : 'destination-local'} accessibilityRole="radio"
      accessibilityState={{selected, checked:selected, disabled}} aria-checked={selected} accessibilityLabel={title + ' · ' + detail}
      disabled={disabled} onPress={() => onSelect(remote)}
      style={({pressed}) => [styles.row, selected && styles.selected, pressed && styles.pressed]}>
      <View style={[styles.radio, selected && styles.checked]} />
      <View style={styles.copy}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
    </Pressable>;
  }
  return <View testID="input-destination" style={styles.section}>
    <Text accessibilityRole="header" style={styles.heading}>{t('下一段文字去向')}</Text>
    <View accessibilityRole="radiogroup" style={styles.options}>
      {choice(false, t('本地文稿'), t('文字只保存在手机上，电脑配对保留。'))}
      {paired && computer && choice(true, computer, t(remoteNote))}
    </View>
    {!paired && <Text style={styles.detail}>{t(problem || '电脑未配对')}</Text>}
    {onSettings && <View testID="input-checks">
      {setting('识别方式',recognition,'voice')}
      {setting('麦克风权限',permission?'已授权':'麦克风未授权','voice')}
      {setting('识别提示音',!sounds?'提示音已关闭':audioBlock?feedbackAudioHint[audioBlock]:'提示音已开启','preferences')}
    </View>}
  </View>;
}
const styles=StyleSheet.create({
  section:{marginTop:16, borderTopWidth:1,borderTopColor:'#d9e6df',paddingTop:12,gap:9},
  heading:{fontSize:15,fontWeight:'600',color:'#29483e'}, options:{gap:8},
  row:{minHeight:48,padding:12,flexDirection:'row',gap:10,borderRadius:10,borderWidth:1,borderColor:'#dbe6e1'},
  selected:{backgroundColor:'#edf7f3',borderColor:'#75ab98'},pressed:{opacity:0.7},
  radio:{marginTop:2,width:17,height:17,borderRadius:9,borderWidth:1.5,borderColor:'#72877e'},
  checked:{borderColor:'#087a69',borderWidth:5},copy:{flex:1,minWidth:0,gap:4},
  title:{fontWeight:'600',fontSize:15,color:'#1c3c33'},detail:{fontSize:13,color:'#4c655b',lineHeight:19},
  setting:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',minHeight:48,paddingVertical:8,gap:8,borderTopWidth:1,borderColor:'#e2ebe6'},
  value:{flexGrow:1,flexBasis:'42%',fontSize:13,textAlign:'right',color:'#4c655b'},
  link:{color:'#09695b',fontSize:14,fontWeight:'600'},
});
