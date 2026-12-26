export type Status={busy:boolean;message:string;settings?:boolean};

export function refinementFailure(code:string|null):Status{
 switch(code){
  case 'credential-unavailable':case 'credential-invalid':case 'auth-rejected':
   return {busy:false,message:'文本服务拒绝凭据。请在设置中重新登记凭据。',settings:true};
  case 'network-tls':case 'redirect-rejected':
   return {busy:false,message:'无法验证文本服务身份。请检查 HTTPS 地址和证书。',settings:true};
  case 'network-failed':
   return {busy:false,message:'无法连接文本服务。请检查 Wi-Fi 和电脑服务，再重试。'};
  case 'timeout':
   return {busy:false,message:'文本修复超时。请稍后重新授权并重试。'};
  case 'rate-limited':case 'http-failed':
   return {busy:false,message:'文本服务暂时不可用。请稍后重新授权并重试。'};
  case 'cancelled':
   return {busy:false,message:'本次文本授权已取消，原文已保留。'};
  default:
   return {busy:false,message:'文本修复结果无法使用。请重试或保留原文。'};
 }
}
