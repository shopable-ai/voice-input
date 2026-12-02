export type AsrRoute = {kind: 'http' | 'stream'; endpoint: string};

export function asrRoute(value: string, allowUsbLoopback = false): AsrRoute {
 const input = value.trim();
 if (allowUsbLoopback && /^ws:\/\/127\.0\.0\.1:18767\/?$/.test(input)) {
  return {kind: 'stream', endpoint: 'ws://127.0.0.1:18767/'};
 }
 // React Native's URL implementation parses authority fields only for HTTP(S).
 // Accept an explicit TLS authority without userinfo, query, or fragment.
 const match = /^(https|wss):\/\/(\[[a-f\d:.]+\]|[a-z\d.-]+)(?::(\d{1,5}))?(\/[a-z\d._~!$&'()*+,;=:@/%-]*)?$/i.exec(input);
 if (!match) throw Error('requires-authorized-tls-asr');
 const [,scheme,host,portText,path = '/'] = match;
 const port = portText === undefined ? 443 : Number(portText);
 const kind = scheme.toLowerCase() === 'https' ? 'http' : 'stream';
 if (!port || port > 65535 || /%(?![a-f\d]{2})/i.test(path) || (kind === 'http' && path !== '/recognize')) {
  throw Error('requires-authorized-tls-asr');
 }
 const authority = host.toLowerCase() + (port === 443 ? '' : ':' + port);
 return {kind, endpoint: scheme.toLowerCase() + '://' + authority + path};
}
