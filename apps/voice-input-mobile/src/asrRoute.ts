export type AsrRoute = {kind: 'http'; endpoint: string} | {kind: 'stream'; endpoint: string};
export const LIVE_ASR_REQUIRED = '请在语音服务中配置并授权 WSS 实时识别服务';
export const BATCH_ASR_UNSUPPORTED = '此地址只支持录音后转写，请在语音服务中配置 WSS 实时识别地址';
export const XFYUN_DIRECT_LABEL='讯飞直连';
export const XFYUN_DIRECT_SETUP='请在语音服务中配置讯飞凭据';
export const XFYUN_DIRECT_UNREACHABLE='未连上讯飞，请检查网络、凭据和 IP 白名单';
const directPrefix='xfyun-direct:';
export function validXfyunRevision(value: unknown): value is string {
 return typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
}
export const xfyunDirectEndpoint=(revision:string)=>directPrefix+revision;
export function xfyunDirectRevision(endpoint:string){
 const revision=endpoint.slice(directPrefix.length);
 return endpoint.startsWith(directPrefix)&&validXfyunRevision(revision)?revision:null;
}

// Public deployment declarations only. No credentials, default selection,
// discovery probes or permission are inferred from this list.
const gateways = [
 ['01', 'FunASR'], ['04', '讯飞听写 V2.0'], ['05', '百炼语音消息（原样）'],
 ['07', '豆包二遍识别'], ['baidu', '百度语音识别'],
] as const;

function parseRoute(value: string, allowUsbLoopback = false): AsrRoute {
 const input = value.trim();
 if (allowUsbLoopback && /^ws:\/\/127\.0\.0\.1:18767\/?$/.test(input)) {
  return {kind: 'stream', endpoint: 'ws://127.0.0.1:18767/'};
 }
 const match = /^(https|wss):\/\/(\[[a-f\d:.]+\]|[a-z\d.-]+)(?::(\d{1,5}))?(\/[a-z\d._~!$&'()*+,;=:@/%-]*)?$/i.exec(input);
 if (!match) throw Error('requires-authorized-tls-asr');
 const [,scheme,host,portText,path = '/'] = match;
 const port = portText === undefined ? 443 : Number(portText);
 const kind = scheme.toLowerCase() === 'https' ? 'http' : 'stream';
 const hostname = host.toLowerCase().replace(/\.$/, '');
 if (!port || port > 65535 || hostname.length > 253 || (!hostname.startsWith('[') &&
   !hostname.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) ||
   /%(?![a-f\d]{2})/i.test(path) || (kind === 'http' && path !== '/recognize')) {
  throw Error('requires-authorized-tls-asr');
 }
 // React Native's URL implementation parses authority fields only for HTTP(S).
 const authority = hostname + (port === 443 ? '' : ':' + port);
 const url = new URL('https://' + authority + path);
 if (!url.hostname) throw Error('requires-authorized-tls-asr');
 const decoded = decodeURIComponent(path);
 if (/\/(?:compare|\.{1,2})(?:[;/]|$)/i.test(decoded) || /[\\%\x00-\x1f]/.test(decoded)) {
  throw Error('requires-authorized-tls-asr');
 }
 return {kind, endpoint: scheme.toLowerCase() + '://' + authority + path};
}

// Treat common proxy aliases as one destination when looking for conflicts.
function destination(endpoint: string) {
 return decodeURIComponent(endpoint).replace(/\/+$/, '');
}

export function asrDeployments(configuration?: string) {
 const choices: {id: string; label: string; endpoint: string}[] = [];
 const blocked = new Set<string>();
 const result = {choices, blocked};
 if (!configuration || configuration.length > 4096) return result;
 let data;
 try { data = JSON.parse(configuration); } catch { return result; }
 if (!data || typeof data !== 'object' || Array.isArray(data)) return result;
 // JSON.parse keeps the last occurrence of a repeated key. A flat map must
 // have exactly one key token per entry, including escaped JSON keys.
 const entries = Object.entries(data);
 const keys = configuration.match(/"(?:[^"\\]|\\.)*"\s*:/g);
 if (keys?.length !== entries.length) return result;
 const addresses = new Map<string,string>();
 const seen = new Set<string>();
 for (const [id,address] of entries) {
  if (typeof address !== 'string' || address.length > 512) continue;
  try {
   const {kind, endpoint} = parseRoute(address);
   const key = destination(endpoint);
   // 08 runs a second full decode after stop, so it is a comparison route.
   if (seen.has(key) || ['06','08','13','14','15'].includes(id)) blocked.add(key);
   seen.add(key);
   if (kind === 'stream') addresses.set(id, endpoint);
  } catch { /* Leave invalid deployments out of the address picker. */ }
 }
 for (const [id,label] of gateways) {
  const endpoint = addresses.get(id);
  if (endpoint && !blocked.has(destination(endpoint))) choices.push({id,label,endpoint});
 }
 return result;
}

export function asrPresets(configuration?: string) {
 return asrDeployments(configuration).choices;
}

const deployments = asrDeployments(process.env.EXPO_PUBLIC_VOICE_ASR_GATEWAYS);
export const gatewayChoices = deployments.choices;
// Only this private stream has a pinned processor and version. Manual routes
// elsewhere (including other paths on the same host) are independent.
const lanOrigin = process.env.EXPO_PUBLIC_VOICE_IAT_ORIGIN;
export const lanIat = lanOrigin && /^https:\/\/[a-z0-9-]+\.local:18769$/.test(lanOrigin)
 ? {origin:lanOrigin, endpoint:lanOrigin.replace('https:', 'wss:') + '/asr/04/xfyun-iat-v2/r1',
    id:'04', label:'讯飞听写 V2.0', processor:'xfyun-iat-v2', revision:'r1'} as const : undefined;
export function asrRoute(value: string, allowUsbLoopback = false): AsrRoute {
 const route = parseRoute(value, allowUsbLoopback);
 if (lanIat && route.endpoint !== lanIat.endpoint &&
     destination(route.endpoint).startsWith(lanIat.endpoint.slice(0, lanIat.endpoint.lastIndexOf('/') + 1))) {
  throw Error('ambiguous-asr-destination');
 }
 if (deployments.blocked.has(destination(route.endpoint))) throw Error('ambiguous-asr-destination');
 return route;
}

export function gatewayFor(endpoint: string) {
 if (lanIat && endpoint === lanIat.endpoint) return lanIat;
 return gatewayChoices.find(choice => destination(choice.endpoint) === destination(endpoint));
}

// Unknown/manual destinations have no declared processing location.
export function forwardsToCloud(gateway: ReturnType<typeof gatewayFor>) {
 return !!gateway && ['04', '05', '07', 'baidu'].includes(gateway.id);
}

// This identity covers both a preset and the same address entered by hand.
// A deployment that changes recipients without changing its route ID must
// rotate its public revision or publish a fresh endpoint.
export function asrRecipient(endpoint: string) {
 const revision=xfyunDirectRevision(endpoint);
 if(revision)return JSON.stringify(['xfyun-iat-v2-direct','iat.cn-huabei-1.xf-yun.com/v1',revision,'r1']);
 // Callers pass the applied, normalized endpoint, including development loopback.
 if (deployments.blocked.has(destination(endpoint))) throw Error('ambiguous-asr-destination');
 if (lanIat && endpoint === lanIat.endpoint) return JSON.stringify([endpoint, lanIat.id, lanIat.processor, lanIat.revision]);
 return JSON.stringify([endpoint, gatewayFor(endpoint)?.id ?? 'manual',
  process.env.EXPO_PUBLIC_VOICE_ASR_GATEWAY_REVISION ?? '']);
}
