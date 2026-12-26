const { isIP, isIPv4 } = require('node:net');

function isPrivateIPv4(address) {
  if (!isIPv4(address ?? '')) return false;
  const [first, second] = address.split('.').map(Number);
  return first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168);
}

function isReceiverLanIP(address) {
  return isPrivateIPv4(address) || (isIP(address) === 6 &&
    (/^f[cd][0-9a-f]{2}:/i.test(address) || /^fe[89ab][0-9a-f]:[^%]*%[a-z0-9_.-]{1,32}$/i.test(address)));
}

function webLanConfig(env, port) {
  const { VOICE_INPUT_WEB_LAN_HOST: address, VOICE_INPUT_WEB_LAN_CLIENT: client,
    VOICE_INPUT_WEB_TLS_HOSTNAME: hostname = address, VOICE_INPUT_WEB_TLS_CERT: cert,
    VOICE_INPUT_WEB_TLS_KEY: key } = env;
  if (![address, client, hostname, cert, key].some(Boolean)) return undefined;
  if (!isPrivateIPv4(address) || (client && !isPrivateIPv4(client)) || !cert || !key ||
      !Number.isInteger(port) || port < 1 || port > 65535 ||
      !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(hostname ?? '')) {
    throw new Error('Set a private IPv4 VOICE_INPUT_WEB_LAN_HOST and provide a TLS certificate and key');
  }

  const url = new URL('https://' + hostname + ':' + port);
  function acceptsConnection(request) {
    const remote = request.socket.remoteAddress;
    return request.socket.encrypted === true && request.headers.host === url.host &&
      isPrivateIPv4(remote) && (!client || remote === client);
  }
  function acceptsApi(request) {
    const {origin, 'sec-fetch-site': fetchSite} = request.headers;
    return acceptsConnection(request) && (fetchSite === undefined || fetchSite === 'same-origin') &&
      (origin === url.origin || (request.method === 'GET' && origin === undefined));
  }
  function apiOrigin(request) {
    return request.headers.origin === url.origin && acceptsApi(request) ? url.origin : null;
  }
  return { address, cert, key, origin: url.origin, acceptsConnection, acceptsApi, apiOrigin };
}

module.exports = { isReceiverLanIP, webLanConfig };
