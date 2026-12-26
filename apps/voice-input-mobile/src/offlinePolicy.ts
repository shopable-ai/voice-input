import {xfyunDirectEndpoint, validXfyunRevision} from './asrRoute';
import type {Settings} from './storage';

// Recognition and delivery are independent choices. Connection errors cannot change either one.
export function offlineChoice(settings: Settings, local: boolean, unpaired: boolean) {
  if (settings.offlineMandarin === true) return 'active';
  if (settings.offlineMandarin === false || settings.xfyunDirect || settings.endpoint || settings.authorized || settings.lang !== 'zh') return 'hidden';
  if (local) return 'offer';
  if (!unpaired || settings.localInputPairingEpoch || settings.receiverAutoSendEpoch) return 'hidden';
  return 'offer';
}

// A capture snapshot never carries dormant service credentials into the offline path.
export function captureSettings(settings: Settings, offline: boolean): Settings {
  const {customAsr, ...active} = settings;
  if (!offline) {
    const direct=active.xfyunDirect;
    if(direct){
      const revision=validXfyunRevision(direct.revision)?direct.revision:null;
      return {...active, legacyUsbGrant:undefined, endpoint:revision?xfyunDirectEndpoint(revision):'',
        authorized:!!revision&&direct.authorized, lang:'zh', offlineMandarin:false};
    }
    return {...active, offlineMandarin:false};
  }
  return {...active, endpoint:'', authorized:false, lang:'zh', offlineMandarin:true};
}

export function mandarinText(text: string) {
  if (typeof text !== 'string' || text.length > 100000) throw Error('offline-invalid-result');
  return text.trim().replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, '$1');
}
