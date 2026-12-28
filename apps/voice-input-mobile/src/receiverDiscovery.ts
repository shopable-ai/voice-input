const discoveryPath = '/voice-input/receiver-discovery.json';
const maxCandidates = 16;

export type ReceiverCandidate = { name: string; host: string; port: number; deviceId?: string | null };
export type ReceiverSearchState =
  | { status: 'idle' | 'searching' | 'empty' }
  | { status: 'error'; error?: string }
  | { status: 'found'; candidates: ReceiverCandidate[]; identityConflict?: boolean; refreshed?: number };

export function candidateAddress({ host, port }: ReceiverCandidate): string {
  const authority = host.includes(':') ? '[' + host + ']' : host;
  return receiverAddressForForm(authority + ':' + port);
}

// Native sockets keep the literal zone separator. The form and Web bridge use
// the escaped separator from HTTPS URLs.
export function receiverAddressForForm(address: string): string {
  return address.startsWith('[') ? address.replace('%', '%25') : address;
}

export function receiverAddressForNative(address: string): string {
  return address.startsWith('[') ? address.replace('%25', '%') : address;
}

export function receiverCandidateKey(candidate: ReceiverCandidate): string {
  return JSON.stringify([candidate.deviceId || null, endpointKey(candidateAddress(candidate))]);
}

// Resolve conflicts before filtering known computers. A later repeat or an
// anonymous record cannot make a disputed address selectable again.
export function receiverEndpoints(candidates: ReceiverCandidate[], known: ComputerAddress[] = []) {
  const saved = new Map<string, Set<string>>();
  for (const row of known) {
    if (!row.deviceId) continue;
    const key = endpointKey(row.address);
    const ids = saved.get(key) ?? new Set<string>();
    ids.add(row.deviceId);
    saved.set(key, ids);
  }
  const byAddress = new Map<string, ReceiverCandidate | null>();
  for (const candidate of candidates) {
    const address = endpointKey(candidateAddress(candidate));
    const ids = saved.get(address);
    const previous = byAddress.get(address);
    if (previous === null) continue;
    if (candidate.deviceId && ((previous?.deviceId && previous.deviceId !== candidate.deviceId) ||
        (ids && (ids.size !== 1 || !ids.has(candidate.deviceId))))) {
      byAddress.set(address, null);
    } else if (!previous || (candidate.deviceId && !previous.deviceId)) {
      byAddress.set(address, candidate);
    }
  }
  const endpoints = [...byAddress.values()].filter(candidate => candidate !== null);
  return {endpoints, identityConflict: endpoints.length !== byAddress.size};
}

// Keep every hint for the existing credential until authentication. Collapsing
// to one endpoint per ID here could leave only a stale address after a move.
export function receiverAddresses(endpoints: ReceiverCandidate[], deviceId: string) {
  return endpoints.filter(candidate => candidate.deviceId === deviceId).map(candidateAddress).slice(0, maxCandidates);
}

type ComputerAddress = { deviceId: string; address: string };

// Only HTTPS is supported. Compare locally without resolving hostnames or
// rewriting the address used for authentication.
function endpointKey(address: string): string {
  const authority = normalizeReceiverAddressInput(address.trim());
  if (!isReceiverAddress(authority)) return JSON.stringify(['invalid', address]);
  const split = authority.lastIndexOf(':');
  const host = authority.slice(0, split).replace(/^\[|\]$/g, '');
  const canonical = isIPv6(host) ? canonicalIPv6(host) : host.toLowerCase().replace(/\.$/, '');
  return JSON.stringify(['https', canonical, Number(authority.slice(split + 1))]);
}

// A scope is part of the address. Interface names are case sensitive.
function canonicalIPv6(host: string): string {
  const [ip, scope] = host.split('%25');
  const [left, right] = ip.split('::');
  const groups = (part: string) => (part ? part.split(':') : []).flatMap(group => {
    if (!group.includes('.')) return [parseInt(group, 16).toString(16)];
    const [a, b, c, d] = group.split('.').map(Number);
    return [(a * 256 + b).toString(16), (c * 256 + d).toString(16)];
  });
  const start = groups(left), end = groups(right ?? '');
  return [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end].join(':') + (scope ? '%' + scope : '');
}

// Preserve vault order and original records. A pending authorization and the
// active epoch are managed separately, even when both use the same port.
export function visibleConfiguredComputers<T extends ComputerAddress & { epoch?: string }>(records: T[]): T[] {
  const identities = new Set<string>();
  return records.filter(item => {
    const key = JSON.stringify([item.deviceId || endpointKey(item.address), item.epoch]);
    if (identities.has(key)) return false;
    identities.add(key);
    return true;
  });
}

export function visibleReceiverCandidates(candidates: ReceiverCandidate[], known: ComputerAddress[] = []): ReceiverCandidate[] {
  const seen = new Set(known.map(row => row.deviceId));
  const saved = new Set(known.map(row => endpointKey(row.address)));
  return receiverEndpoints(candidates, known).endpoints.filter(candidate => {
    if (saved.has(endpointKey(candidateAddress(candidate)))) return false;
    // One display hint per advertised ID, never a grant of trust. Anonymous
    // announcements were already grouped by endpoint, not by name or host.
    if (!candidate.deviceId) return true;
    if (seen.has(candidate.deviceId)) return false;
    seen.add(candidate.deviceId);
    return true;
  });
}

export function normalizeReceiverAddressInput(value: string): string {
  return value.replace(/[。．｡]/g, '.').replace(/：/g, ':')
    .replace(/［/g, '[').replace(/］/g, ']').replace(/^https:[/][/]/i, '');
}

function isIPv4(host: string): boolean {
  const labels = host.split('.');
  return labels.length === 4 && labels.every(label => /^(0|[1-9][0-9]{0,2})$/.test(label) && Number(label) <= 255);
}

function isIPv6(host: string): boolean {
  const [ip, scope, ...rest] = host.split('%25');
  if (rest.length || (scope !== undefined && !/^[a-z0-9_.-]+$/i.test(scope))) return false;
  const halves = ip.split('::');
  if (halves.length > 2 || !ip.includes(':')) return false;
  const groups = halves.filter(Boolean).flatMap(half => half.split(':'));
  const last = groups[groups.length - 1];
  const hasIpv4 = !!last && last.includes('.');
  if (hasIpv4 && (!ip.endsWith(last) || !isIPv4(last))) return false;
  const hexGroups = hasIpv4 ? groups.slice(0, -1) : groups;
  if (!hexGroups.every(group => /^[a-f0-9]{1,4}$/i.test(group))) return false;
  const count = hexGroups.length + (hasIpv4 ? 2 : 0);
  return halves.length === 2 ? count < 8 : count === 8;
}

export function isReceiverAddress(value: string, { allowIPv6 = true } = {}): boolean {
  const match = /^(?:\[([a-z0-9:.%_-]+)\]|([a-z0-9.-]+)):([0-9]{1,5})$/i.exec(value.trim());
  if (!match) return false;
  const [, ipv6, host, port] = match;
  if (Number(port) < 1 || Number(port) > 65535) return false;
  if (ipv6) return allowIPv6 && ipv6.length <= 253 && isIPv6(ipv6);
  if (/^[0-9.]+$/.test(host)) return isIPv4(host);
  const name = host.replace(/\.$/, '');
  return name.length <= 253 && name.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

function isCandidate(entry: unknown): entry is ReceiverCandidate {
  if (!entry || typeof entry !== 'object') return false;
  const { name, host, port, deviceId } = entry as Partial<ReceiverCandidate>;
  return typeof name === 'string' && name.length > 0 && name.length <= 253 &&
    name === name.trim() && !/[\p{Cc}\u202a-\u202e\u2066-\u2069\uFFFD]/u.test(name) &&
    typeof host === 'string' && host.length <= 253 && (isIPv4(host) || isIPv6(host.replace('%', '%25'))) &&
    typeof port === 'number' && Number.isInteger(port) && port > 0 && port <= 65535 &&
    (deviceId === undefined || (typeof deviceId === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(deviceId)));
}

function parseDirectory(data: unknown): ReceiverCandidate[] {
  const directory = data as { version?: unknown; candidates?: unknown } | null;
  if (directory?.version !== 1 || !Array.isArray(directory.candidates) ||
      directory.candidates.length > maxCandidates || !directory.candidates.every(isCandidate)) {
    throw new Error('Invalid receiver discovery response');
  }
  return directory.candidates.map(({ name, host, port, deviceId }) => ({ name, host, port, ...(deviceId && { deviceId }) }));
}

export async function discoverReceivers(signal: AbortSignal): Promise<ReceiverCandidate[]> {
  const response = await fetch(discoveryPath, {
    signal, cache: 'no-store', redirect: 'error', mode: 'same-origin', headers: { Accept: 'application/json' },
  });
  if (!response.ok || response.redirected || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    throw new Error('Receiver discovery unavailable');
  }
  const body = await response.text();
  if (body.length > 16_384) throw new Error('Invalid receiver discovery response');
  return parseDirectory(JSON.parse(body));
}
