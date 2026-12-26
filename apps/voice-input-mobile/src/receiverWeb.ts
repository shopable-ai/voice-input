import type {Exchange} from './receiverDelivery';

export class ReceiverWebError extends Error {
  constructor(readonly code: string) { super(code); }
}

const base = '/voice-input/receiver/';

export async function receiverWebRequest<Result>(action: string, body: object = {}, signal?: AbortSignal): Promise<Result> {
  const response = await fetch(base + action, {
    method: 'POST',
    mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    headers: {Accept: 'application/json', 'Content-Type': 'application/json'},
    body: JSON.stringify(body), signal,
  });
  if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    throw new ReceiverWebError('receiver-web-unavailable');
  }
  const value = await response.json();
  if (!response.ok) throw new ReceiverWebError(typeof value?.error === 'string' ? value.error : 'receiver-web-unavailable');
  return value as Result;
}

export async function pairDiscoveredReceiver<Binding>(
  receiver: {address: string; pin: string; deviceId: string},
  signal: AbortSignal,
): Promise<Binding> {
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(132_000)]);
  const started = await receiverWebRequest<{binding?: Binding; requestId?: string}>(
    'auto-start', {address: receiver.address, pin: receiver.pin, deviceId: receiver.deviceId}, bounded);
  if (started?.binding) return started.binding;
  const {requestId} = started ?? {};
  if (typeof requestId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(requestId)) {
    throw new ReceiverWebError('invalid-response');
  }
  while (!bounded.aborted) {
    bounded.throwIfAborted();
    try {
      const finished = await receiverWebRequest<{state?: 'PENDING'; binding?: Binding}>('auto-finish', {requestId}, bounded);
      if (finished?.binding) return finished.binding;
      if (finished?.state !== 'PENDING') throw new ReceiverWebError('invalid-response');
    } catch (error) {
      if (!(error instanceof ReceiverWebError && error.code === 'receiver-busy')) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw bounded.reason;
}

export const exchangeWebOnce = (request: Exchange, signal?: AbortSignal) =>
  receiverWebRequest<unknown>('exchange', request, signal);
