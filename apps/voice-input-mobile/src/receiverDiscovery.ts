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
  return candidate.deviceId || candidateAddress(candidate).toLowerCase();
}

// Resolve conflicts before filtering known computers. A later repeat or an
// anonymous record cannot make a disputed address selectable again.
export function receiverEndpoints(candidates: ReceiverCandidate[]) {
  const byAddress = new Map<string, ReceiverCandidate | null>();
  for (const candidate of candidates) {
    const address = candidateAddress(candidate).toLowerCase();
    const previous = byAddress.get(address);
    if (previous === null) continue;
    if (previous?.deviceId && candidate.deviceId && previous.deviceId !== candidate.deviceId) {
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

export function newReceiverCandidates(candidates: ReceiverCandidate[], target?: { deviceId: string; address: string } | null): ReceiverCandidate[] {
  const seen = new Set<string>();
  return receiverEndpoints(candidates).endpoints.flatMap(candidate => {
    const key = receiverCandidateKey(candidate);
    const alreadyPaired = target && (candidate.deviceId ? candidate.deviceId === target.deviceId : key === target.address.toLowerCase());
    if (alreadyPaired || seen.has(key)) return [];
    seen.add(key);
    return [candidate];
  });
}

export function visibleReceiverCandidates(candidates: ReceiverCandidate[], target?: { deviceId: string; address: string } | null): ReceiverCandidate[] {
  const visible = new Map<string, ReceiverCandidate>();
  for (const candidate of newReceiverCandidates(candidates, target)) {
    // Distinct receivers can share a host. Only legacy advertisements lack
    // an identity and need the older one-port-per-host fallback.
    if (candidate.deviceId) {
      visible.set(candidate.deviceId, candidate);
      continue;
    }
    const { host, port } = candidate;
    const scopeStart = host.indexOf('%');
    const key = scopeStart === -1 ? host.toLowerCase() : host.slice(0, scopeStart).toLowerCase() + host.slice(scopeStart);
    const previous = visible.get(key);
    // Prefer the lowest available port so a change in announcement order does not switch rows.
    if (!previous || port < previous.port) visible.set(key, candidate);
  }
  return [...visible.values()];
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
