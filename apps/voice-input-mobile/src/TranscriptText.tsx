import React, {useMemo, useState} from 'react';
import {Platform, StyleSheet, Text, useWindowDimensions, View, type TextProps} from 'react-native';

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

export function TranscriptText({text, ...props}: TextProps & {text: string}) {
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
  text: {fontSize, lineHeight, color: '#35564a', flexShrink: 0, includeFontPadding: false},
});
