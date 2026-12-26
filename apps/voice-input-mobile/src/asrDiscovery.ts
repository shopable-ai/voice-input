import { fetch } from 'expo/fetch';
import { getNetworkStateAsync, NetworkStateType } from 'expo-network';
import { asrBonjourAvailable, discoverAsrBonjour } from './asrBonjour';
import { asrRoute, lanIat } from './asrRoute';

const discoveryPath = '/voice-input/asr-discovery.json';
const healthPath = '/voice-input/asr-health.json';
const maxServices = 16;
const maxFixedHosts = 8;
const maxJsonSize = 16_384;
export type AsrService = { name: string; endpoint: string };
type DiscoveryIssue = 'unavailable' | 'directory' | 'network' | 'timeout';
export type AsrSearchResult = { services: AsrService[]; issue?: DiscoveryIssue };

function serviceName(name: unknown, fallback: string) {
  return (typeof name === 'string'
    ? name.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 80)
    : '') || fallback;
}

function httpsAddress(endpoint: string) {
  return new URL(endpoint.replace(/^wss:/, 'https:'));
}

// A pinned shortcut only needs its own health check. Discovery is optional.
export type IatStatus = '04' | 'disabled';
export async function checkLanIat(signal: AbortSignal): Promise<IatStatus> {
  if (!lanIat || signal.aborted) throw Error('unavailable');
  const service = lanIat;
  const response = await bounded(signal, 2500, async scoped => {
    const health = await readJson(service.origin + healthPath, scoped, false) as Record<string, unknown> | null;
    if (health?.version !== 1 || health.service !== 'voice-input-asr' ||
        health.endpoint !== service.endpoint || health.id !== service.id ||
        health.processor !== service.processor || health.revision !== service.revision ||
        typeof health.ready !== 'boolean') throw Error('invalid-asr-health');
    return health.ready ? '04' as const : 'disabled' as const;
  });
  if (signal.aborted || response.status !== 'ok') throw Error('asr-unreachable');
  return response.data;
}

export function parseAsrDiscovery(data: unknown): AsrService[] {
  const directory = data as { version?: unknown; services?: unknown } | null;
  if (directory?.version !== 1 || !Array.isArray(directory.services) || directory.services.length > maxServices) {
    throw Error('invalid-asr-directory');
  }

  const services = new Map<string, AsrService>();
  for (const entry of directory.services) {
    if (typeof entry?.endpoint !== 'string' || entry.endpoint.length > 512) continue;
    try {
      const { endpoint } = asrRoute(entry.endpoint);
      const parsed = httpsAddress(endpoint);
      if (!parsed.hostname || services.has(endpoint)) continue;
      services.set(endpoint, { name: serviceName(entry.name, parsed.hostname), endpoint });
    } catch {
      // Skip a bad advertisement while keeping usable services in the directory.
    }
  }
  if (directory.services.length && !services.size) throw Error('invalid-asr-directory');
  return Array.from(services.values());
}

async function readJson(url: string, signal: AbortSignal, web: boolean): Promise<unknown> {
  const response = await fetch(url, {
    ...(web && { cache: 'no-store' }), signal, credentials: 'omit', redirect: 'error', headers: { Accept: 'application/json' },
  });
  return readJsonResponse(response);
}

async function readJsonResponse(response: Awaited<ReturnType<typeof fetch>>): Promise<unknown> {
  if (!response.ok || response.redirected || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    void response.body?.cancel().catch(() => {});
    throw Error('invalid-asr-response');
  }
  const reader = response.body?.getReader();
  if (!reader) throw Error('invalid-asr-response');
  const bytes = new Uint8Array(maxJsonSize);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.byteLength > bytes.length) throw Error('invalid-asr-response');
      bytes.set(value, length);
      length += value.byteLength;
    }
    const body = bytes.subarray(0, length);
    const json = typeof TextDecoder === 'undefined'
      ? decodeURIComponent(Array.from(body, byte => '%' + byte.toString(16).padStart(2, '0')).join(''))
      : new TextDecoder().decode(body);
    return JSON.parse(json);
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export async function probeBatchAsr(endpoint: string, signal: AbortSignal, web: boolean): Promise<boolean> {
  const init = { signal, credentials: 'omit', redirect: 'error', ...(web && { cache: 'no-store' }) } as const;
  const healthUrl = new URL(healthPath, endpoint).href;
  // Older deployments may omit the health route or its browser CORS headers.
  const health = await fetch(healthUrl, init).catch(() => null);
  if (health && health.status !== 404 && health.status !== 405) {
    if (health.url !== healthUrl) {
      void health.body?.cancel().catch(() => {});
      return false;
    }
    const data = await readJsonResponse(health).catch(() => null) as {
      version?: unknown; service?: unknown; ready?: unknown; endpoint?: unknown;
    } | null;
    return data?.version === 1 && data.service === 'voice-input-asr' &&
      data.ready === true && data.endpoint === endpoint;
  }
  void health?.body?.cancel().catch(() => {});
  if (signal.aborted) return false;
  const response = await fetch(endpoint, { ...init, method: 'HEAD' }).catch(() => null);
  if (!response || response.redirected || response.url !== endpoint) return false;
  const allow = response.headers.get('allow');
  // Flask exposes a POST-only route as 405 for HEAD. Some CORS gateways hide Allow.
  return response.ok || response.status === 405 && (!allow || allow.split(/\s*,\s*/).includes('POST'));
}

function fixedOrigins(): string[] {
  const portText = process.env.EXPO_PUBLIC_VOICE_ASR_LAN_PORT?.trim() ?? '';
  const configuredHosts: string = process.env.EXPO_PUBLIC_VOICE_ASR_LAN_HOSTS ?? '';
  const hosts = configuredHosts.toLowerCase().split(',').map(host => host.trim()).filter(Boolean);
  const port = Number(portText);
  if (!/^\d{1,5}$/.test(portText) || port < 1 || port > 65535 || hosts.length > maxFixedHosts) return [];

  return Array.from(new Set(hosts.filter(host => {
    const labels = host.split('.');
    if (host.length > 253 || labels.length < 2 || !labels.every(label => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/.test(label))) return false;
    const suffix = labels[labels.length - 1];
    if (!/^\d+$/.test(suffix)) return /^[a-z]/.test(suffix);
    if (labels.length !== 4 || !labels.every(label => /^(0|[1-9]\d{0,2})$/.test(label) && Number(label) < 256)) return false;
    const [first, second] = labels.map(Number);
    return first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168);
  }).map(host => port === 443 ? 'https://' + host : 'https://' + host + ':' + port)));
}

async function readHealth(origin: string, signal: AbortSignal, web: boolean): Promise<AsrService | null> {
  const health = await readJson(origin + healthPath, signal, web) as {
    version?: unknown; service?: unknown; ready?: unknown; endpoint?: unknown; name?: unknown;
  } | null;
  if (health?.version !== 1 || health.service !== 'voice-input-asr' || health.ready !== true ||
      typeof health.endpoint !== 'string' || health.endpoint.length > 512) return null;
  const { endpoint } = asrRoute(health.endpoint);
  const address = httpsAddress(endpoint);
  if (address.origin !== origin) return null;
  return { name: serviceName(health.name, address.hostname), endpoint };
}

type Lookup<T> = { status: 'ok'; data: T } | { status: 'failed' | 'timeout' };

async function bounded<T>(parent: AbortSignal, milliseconds: number, run: (signal: AbortSignal) => Promise<T>): Promise<Lookup<T>> {
  if (parent.aborted) return { status: 'failed' };
  const controller = new AbortController();
  let finish!: (result: Lookup<T>) => void;
  const stopped = new Promise<Lookup<T>>(resolve => { finish = resolve; });
  const onAbort = () => { finish({ status: 'failed' }); controller.abort(); };
  const timer = setTimeout(() => { finish({ status: 'timeout' }); controller.abort(); }, milliseconds);
  parent.addEventListener('abort', onAbort, { once: true });
  try {
    return await Promise.race([stopped, run(controller.signal).then(
      data => ({ status: 'ok', data } as const), () => ({ status: 'failed' } as const),
    )]);
  } finally {
    clearTimeout(timer);
    parent.removeEventListener('abort', onAbort);
    controller.abort();
  }
}

export async function discoverAsrServices(web: boolean, signal: AbortSignal): Promise<AsrSearchResult> {
  const directory = web ? discoveryPath : process.env.EXPO_PUBLIC_VOICE_ASR_DISCOVERY_URL;
  const fixed = fixedOrigins();
  const canBrowse = !web && asrBonjourAvailable;
  if (!directory && !fixed.length && !canBrowse) return { services: [], issue: 'unavailable' };
  const directoryLookup = directory ? bounded(signal, web ? 5400 : 3600, async scoped => {
    if (!web && new URL(directory).protocol !== 'https:') throw Error('invalid-asr-directory');
    return parseAsrDiscovery(await readJson(directory, scoped, web));
  }) : null;
  const lan = web ? null : await bounded(signal, 800, async () => {
    const network = await getNetworkStateAsync();
    return network.isConnected && network.type === NetworkStateType.WIFI;
  });
  const lanAvailable = web || (lan?.status === 'ok' && lan.data === true);
  const bonjourLookup = canBrowse && lanAvailable
    ? bounded(signal, 3900, async scoped => parseAsrDiscovery(await discoverAsrBonjour(scoped)))
    : null;

  const health = new Map<string, Promise<Lookup<AsrService | null>>>();
  function verify(origin: string) {
    const request = health.get(origin) ?? bounded(signal, 2200, scoped => readHealth(origin, scoped, web));
    health.set(origin, request);
    return request;
  }

  const [published, announced] = await Promise.all([directoryLookup, bonjourLookup]);
  const advertised = new Map<string, AsrService>();
  for (const source of [published, announced]) {
    if (source?.status !== 'ok') continue;
    for (const candidate of source.data) {
      if (!advertised.has(candidate.endpoint)) advertised.set(candidate.endpoint, candidate);
    }
  }
  const prioritized = Array.from(advertised.values()).slice(0, maxServices);
  const verified = prioritized.map(async candidate => {
    const result = await verify(httpsAddress(candidate.endpoint).origin);
    return result.status === 'ok' && result.data?.endpoint === candidate.endpoint ? candidate : null;
  });
  const probed = lanAvailable ? fixed.map(async origin => {
    const result = await verify(origin);
    return result.status === 'ok' ? result.data : null;
  }) : [];
  const results = await Promise.all([...verified, ...probed]);
  const services = new Map<string, AsrService>();
  for (const service of results) {
    if (service && !services.has(service.endpoint) && services.size < maxServices) services.set(service.endpoint, service);
  }
  if (services.size) return { services: Array.from(services.values()) };

  const checks = [published, announced, ...(await Promise.all(health.values()))];
  const issue: DiscoveryIssue | undefined = checks.some(check => check?.status === 'timeout') ? 'timeout'
    : published?.status === 'failed' ? 'directory'
    : !lanAvailable || announced?.status === 'failed' ? 'network' : undefined;
  return { services: [], issue };
}
