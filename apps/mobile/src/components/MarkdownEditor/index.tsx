import React, { useRef, useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { escapeJS } from '../../utils/text';

interface MarkdownEditorProps {
  value: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  theme?: 'light' | 'dark';
}

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  value,
  onChange,
  placeholder = '语音识别结果将在这里显示...',
  theme = 'dark',
}) => {
  const webViewRef = useRef<WebView>(null);

  useEffect(() => {
    // 当外部值变化时，更新编辑器内容
    if (webViewRef.current) {
      const escapedValue = escapeJS(value);
      webViewRef.current.injectJavaScript(`
        if (window.vditor) {
          window.vditor.setValue('${escapedValue}');
        }
        true;
      `);
    }
  }, [value]);

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === 'change' && onChange) {
        onChange(data.value);
      } else if (data.type === 'ready') {
        console.log('[MarkdownEditor] Vditor 已初始化');
      }
    } catch (error) {
      console.error('[MarkdownEditor] 处理消息失败:', error);
    }
  };

  const insertValue = (text: string) => {
    if (webViewRef.current) {
      const escapedText = escapeJS(text);
      webViewRef.current.injectJavaScript(`
        if (window.vditor) {
          window.vditor.insertValue('${escapedText}');
        }
        true;
      `);
    }
  };

  const setValue = (text: string) => {
    if (webViewRef.current) {
      const escapedText = escapeJS(text);
      webViewRef.current.injectJavaScript(`
        if (window.vditor) {
          window.vditor.setValue('${escapedText}');
        }
        true;
      `);
    }
  };

  // 暴露方法给父组件
  React.useImperativeHandle(
    React.createRef(),
    () => ({
      insertValue,
      setValue,
    }),
    [],
  );

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/vditor@3.9.9/dist/index.css" />
      <script src="https://cdn.jsdelivr.net/npm/vditor@3.9.9/dist/index.min.js"></script>
      <style>
        * {
          margin: 0;
          padding: 0;
          box-sizing: border-box;
        }
        html, body {
          width: 100%;
          height: 100%;
          overflow: hidden;
        }
        #vditor {
          width: 100%;
          height: 100%;
        }
      </style>
    </head>
    <body>
      <div id="vditor"></div>
      <script>
        window.vditor = new Vditor('vditor', {
          width: '100%',
          height: '100%',
          mode: 'ir',
          theme: '${theme}',
          outline: { enable: false },
          counter: {
            enable: true,
            type: 'markdown'
          },
          placeholder: '${placeholder}',
          cache: { enable: false },
          typewriterMode: true,
          toolbar: [
            'emoji', 'headings', 'bold', 'italic', 'strike',
            '|', 'list', 'ordered-list', 'check', 'quote',
            '|', 'undo', 'redo',
            '|', 'edit-mode'
          ],
          after: () => {
            window.vditor.setValue('${escapeJS(value)}');
            window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'ready'
            }));
          },
          input: (value) => {
            window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'change',
              value: value
            }));
          }
        });
      </script>
    </body>
    </html>
  `;

  return (
    <View style={styles.container}>
      <WebView
        ref={webViewRef}
        source={{ html }}
        onMessage={handleMessage}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        startInLoadingState={true}
        style={styles.webview}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#1E1E1E',
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
});
