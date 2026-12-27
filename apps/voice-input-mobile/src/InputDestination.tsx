import React, {useEffect, useState} from 'react';
import { AppState, Platform } from 'react-native';
import { feedbackAudioHint, readFeedbackAudioBlock } from './voiceFeedback';
import { Pressable, StyleSheet, Text, View } from 'react-native';

export type InputDestinationProps = {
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
  multi?: boolean; pointing?: boolean;
  onSettings?: (section: 'voice' | 'preferences') => void;
};

export function destinationNote(mode: InputDestinationProps['mode']) {
  return mode === 'panel' ? '松手或点「停止」后，本段自动写入面板文稿，不会写到其他应用的光标处。'
    : mode === 'focused' ? '起录时检查电脑光标。终稿写入同一输入框。' : '录完后核对本段，再发送到电脑。';
}

// ComputerSettings supplies the actual device rows so selection and management share one list.
export function InputDestination({t, local, pointing, disabled, onSelect, recognition, permission, sounds, onSettings,
  header, children}: InputDestinationProps & {
    t: (key: string) => string;
    header: React.ReactNode;
    children: React.ReactNode;
  }) {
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
  const title = t('下一段文字去向');
  const localTitle = t('本地文稿');
  const localDetail = t('文字只保存在手机上，电脑配对保留。');
  return <View testID="input-destination" style={styles.section}>
    {header}
    {pointing && <Text style={styles.detail}>{t('已启用指向选机。手选电脑或本地文稿即可退出。')}</Text>}
    <View accessibilityRole="radiogroup" accessibilityLabel={title} style={styles.options}>
      <Pressable testID="destination-local" accessibilityRole="radio"
        accessibilityState={{selected:local, checked:local, disabled}} aria-checked={local}
        accessibilityLabel={localTitle + ' · ' + localDetail} disabled={disabled} onPress={() => onSelect(false)}
        style={({pressed}) => [styles.row, local && styles.selected, pressed && styles.pressed]}>
        <View style={[styles.radio, local && styles.checked]} />
        <Text style={styles.title}>{localTitle}</Text>
        {local && <Text style={styles.selectedLabel}>{t('已选')}</Text>}
      </Pressable>
      {children}
    </View>
    {onSettings && <View testID="input-checks">
      {setting('识别方式',recognition,'voice')}
      {setting('麦克风权限',permission?'已授权':'麦克风未授权','voice')}
      {setting('识别提示音',!sounds?'提示音已关闭':audioBlock?feedbackAudioHint[audioBlock]:'提示音已开启','preferences')}
    </View>}
  </View>;
}
const styles=StyleSheet.create({
  section:{marginTop:12, gap:6}, options:{gap:6},
  row:{minHeight:48,paddingHorizontal:10,paddingVertical:8,flexDirection:'row',alignItems:'center',gap:8,
    borderRadius:10,borderWidth:1,borderColor:'#dbe6e1'},
  selected:{backgroundColor:'#edf7f3',borderColor:'#75ab98'},pressed:{opacity:0.7},
  radio:{width:18,height:18,borderRadius:9,borderWidth:1.5,borderColor:'#72877e'},
  checked:{borderColor:'#087a69',borderWidth:5},
  title:{flex:1,minWidth:0,fontWeight:'600',fontSize:15,color:'#1c3c33'},
  selectedLabel:{fontWeight:'600',fontSize:13,color:'#087062',flexShrink:1},
  detail:{fontSize:13,color:'#4c655b',lineHeight:19},
  setting:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',minHeight:48,paddingVertical:8,gap:8,borderTopWidth:1,borderColor:'#e2ebe6'},
  value:{flexGrow:1,flexBasis:'42%',fontSize:13,textAlign:'right',color:'#4c655b'},
  link:{color:'#09695b',fontSize:14,fontWeight:'600'},
});
