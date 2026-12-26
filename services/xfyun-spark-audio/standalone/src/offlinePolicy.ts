import type {Settings} from './storage';

export function offlineChoice(settings: Settings, local: boolean, unpaired: boolean) {
  if (settings.endpoint || settings.authorized || settings.lang !== 'zh') return 'hidden';
  if (local) return settings.offlineMandarin ? 'active' : 'offer';
  if (!unpaired || settings.localInputPairingEpoch || settings.receiverAutoSendEpoch) return 'hidden';
  return 'offer';
}

export function mandarinText(text: string) {
  if (typeof text !== 'string' || text.length > 100000) throw Error('offline-invalid-result');
  return text.trim().replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, '$1');
}
