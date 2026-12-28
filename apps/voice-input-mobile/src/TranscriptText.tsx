import React, {useLayoutEffect, useMemo, useRef, useState} from 'react';
import {Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View, type TextProps} from 'react-native';

// One native scroll window for both speech and status. Let the layout engine
// wrap the entire string, including emoji, line breaks and interim corrections.
// Passive updates must not win the responder from hold, tap or shortcut swipes.
export function CaptionWindow({height,followTail,revision,interactive,children}:{
 height:number;followTail:boolean;revision:string;interactive:boolean;children:React.ReactNode;
}){
 const scroll=useRef<React.ComponentRef<typeof ScrollView>>(null);
 const [overflow,setOverflow]=useState(false);
 const align=React.useCallback(()=>{
  if(followTail)scroll.current?.scrollToEnd({animated:false});
  else scroll.current?.scrollTo({y:0,animated:false});
 },[followTail]);
 useLayoutEffect(align,[align,revision,height]);
 const enabled=interactive&&overflow;
 return <ScrollView ref={scroll} testID="voice-caption-window" style={{height,flex:1,minWidth:0}}
   contentContainerStyle={{flexGrow:1,justifyContent:'center'}}
   pointerEvents={enabled?'auto':'none'} scrollEnabled={enabled} showsVerticalScrollIndicator={enabled}
   bounces={false} overScrollMode="never" keyboardShouldPersistTaps="handled"
   onContentSizeChange={(_,contentHeight)=>{setOverflow(contentHeight>height+0.5);align()}}>
   {children}
 </ScrollView>;
}

const fontSize = 14;
const lineHeight = 18;
const android = Platform.OS === 'android';

// Work backwards one line at a time. A comma cannot normally start the
// second line: reserve room for its preceding word on that line as well.
function lineStart(text: string, end: number, columns: number) {
  let remaining = columns;
  let start = end;
  while (start > 0) {
    const char = text[start - 1];
    const advance = /[\x20-\x7e]/.test(char) ? 0.55 : 1;
    if (remaining < advance) break;
    remaining -= advance;
    start--;
  }
  // Advance to a safe break rather than slicing a word or emoji in half.
  while (start > 0 && start < end && !/[\u3400-\u9fff]/.test(text[start]) &&
    !(/[\s\u3400-\u9fff]/.test(text[start - 1]) && /[\p{L}\p{N}]/u.test(text[start]))) start++;
  return start;
}

function tailStart(text: string, columns: number) {
  if (!columns || text.length <= columns) return 0;
  const last = lineStart(text, text.length, columns);
  if (last === text.length) return 0; // Unbroken run: use the native bottom anchor.
  const first = lineStart(text, last, columns);
  return first === last ? 0 : first;
}

type TranscriptProps = TextProps & {text: string};

export function TranscriptText({inWindow, ...props}: TranscriptProps & {inWindow?: boolean}) {
  // A scrollable parent owns the viewport. Keep the complete text in native
  // layout so the newest line can be followed without guessing glyph widths.
  if (inWindow) {
    const {text, ...rest} = props;
    return <Text {...rest} textBreakStrategy="simple" style={[styles.text, {lineHeight: 20}]}>{text}</Text>;
  }
  return <SummaryText {...props}/>;
}

function SummaryText({text, ...props}: TranscriptProps) {
  const [width, setWidth] = useState(0);
  const {fontScale, scale} = useWindowDimensions();
  const em = android ? Math.ceil(fontSize * fontScale * scale) / scale : fontSize * fontScale;
  const columns = Math.floor(width / em);
  const display = text.trim().replace(/[\r\n\t]+/g, ' ');
  const start = useMemo(() => tailStart(display, columns), [display, columns]);
  const height = 2 * Math.ceil(lineHeight * fontScale);
  // Keep the bottom anchored for variable-width runs and punctuation. Android
  // needs an unconstrained text measurement or Yoga clips off the newest words.
  return <View onLayout={e => setWidth(e.nativeEvent.layout.width)}
    style={[styles.window, android ? {height} : {maxHeight: height}]}>
    <View style={android && [styles.anchor, {minHeight: height}]}>
      <Text {...props} accessibilityLabel={props.accessibilityLabel ?? (start || display !== text ? text : undefined)}
        textBreakStrategy="simple" style={styles.text}>
        {Platform.OS === 'web' && start > 0 && <Text style={styles.prefix}>{display.slice(0, start)}</Text>}
        {display.slice(start)}
      </Text>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  window: {overflow: 'hidden', justifyContent: 'flex-end'},
  anchor: {position: 'absolute', left: 0, right: 0, bottom: 0, justifyContent: 'center'},
  prefix: {display: 'none'},
  text: {fontSize, lineHeight, color: '#fff', textAlign:'center', fontWeight:'600', textShadowColor:'#061532', textShadowRadius:6, flexShrink: 0, includeFontPadding: false},
});
