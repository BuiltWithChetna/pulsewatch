import dns from 'node:dns';
import net from 'node:net';
import { Agent, fetch } from 'undici';
import { env } from '../config/env.js';

/*
 * Every request PulseWatch sends to a user-supplied address goes through this
 * file, so the BLOCK_PRIVATE_TARGETS rule (SSRF protection) has no side door.
 */

const MAX_REDIRECTS = 5;
const CONNECT_TIMEOUT_MS = 30_000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const USER_AGENT = 'PulseWatch/1.0';

const privateRanges = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local, including cloud metadata services
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4],
]) {
  privateRanges.addSubnet(address, prefix, 'ipv4');
}
for (const [address, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96], // IPv4 addresses embedded in IPv6
  ['64:ff9b:1::', 48],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
]) {
  privateRanges.addSubnet(address, prefix, 'ipv6');
}

export function isPrivateAddress(address) {
  return privateRanges.check(address, net.isIPv6(address) ? 'ipv6' : 'ipv4');
}

export class BlockedTargetError extends Error {
  constructor() {
    super('Private network addresses are blocked on this server');
    this.code = 'BLOCKED_TARGET';
  }
}

/** URL hostnames wrap IPv6 addresses in brackets; sockets want them bare. */
export function bareHostname(url) {
  return url.hostname.replace(/^\[|\]$/g, '');
}

/**
 * Rejects anything but http(s), and literal private addresses when blocked.
 * Hostnames are checked by guardedLookup, at the moment of connecting.
 */
export function assertAllowedUrl(url) {
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Only http and https addresses can be contacted');
  }
  const host = bareHostname(url);
  if (env.blockPrivateTargets && net.isIP(host) && isPrivateAddress(host)) {
    throw new BlockedTargetError();
  }
}

/**
 * A drop-in for dns.lookup that refuses private results. The socket connects to
 * the very addresses checked here, so a hostname cannot resolve to a public
 * address for the check and to a private one for the connection.
 */
export function guardedLookup(hostname, options, callback) {
  dns.lookup(hostname, options, (error, result, family) => {
    if (error) {
      callback(error);
      return;
    }
    const addresses = Array.isArray(result) ? result.map((entry) => entry.address) : [result];
    if (env.blockPrivateTargets && addresses.some(isPrivateAddress)) {
      callback(new BlockedTargetError());
      return;
    }
    callback(null, result, family);
  });
}

// pipelining: 0 turns keep-alive off, so each check measures a fresh connection.
const agent = new Agent({
  pipelining: 0,
  connect: { lookup: guardedLookup, timeout: CONNECT_TIMEOUT_MS },
});

/**
 * fetch() that applies the rules above to the first address and every redirect.
 *
 * @param {string} address
 * @param {object} options
 * @param {Record<string, string>} [options.headers] dropped when redirected to another
 *   site, because they may contain credentials
 * @param {(status: number) => boolean} [options.followRedirect]
 */
export async function outboundFetch(
  address,
  { method = 'GET', headers = {}, body, signal, followRedirect = () => true } = {},
) {
  let url = new URL(address);
  let request = { method, headers, body };

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    assertAllowedUrl(url);
    const response = await fetch(url, {
      ...request,
      headers: { 'user-agent': USER_AGENT, ...request.headers },
      redirect: 'manual',
      signal,
      dispatcher: agent,
    });

    const location = response.headers.get('location');
    const isRedirect = REDIRECT_STATUSES.has(response.status) && location;
    if (!isRedirect || !followRedirect(response.status)) return response;

    await response.body?.cancel();
    const nextUrl = new URL(location, url);
    if (nextUrl.origin !== url.origin) request = { ...request, headers: {} };
    // Browsers also turn a redirected POST into a GET, except for 307 and 308.
    if (request.method === 'POST' && response.status <= 303) {
      request = { ...request, method: 'GET', body: undefined };
    }
    url = nextUrl;
  }
  throw new Error('Too many redirects');
}

const NETWORK_ERRORS = {
  ENOTFOUND: 'The hostname could not be found',
  EAI_AGAIN: 'The DNS lookup failed',
  ECONNREFUSED: 'The connection was refused',
  ECONNRESET: 'The connection was closed unexpectedly',
  UND_ERR_SOCKET: 'The connection was closed unexpectedly',
  EHOSTUNREACH: 'The host could not be reached',
  ENETUNREACH: 'The network could not be reached',
  ETIMEDOUT: 'Timed out while connecting',
  UND_ERR_CONNECT_TIMEOUT: 'Timed out while connecting',
  CERT_HAS_EXPIRED: 'The SSL certificate has expired',
  DEPTH_ZERO_SELF_SIGNED_CERT: 'The SSL certificate is self-signed',
  SELF_SIGNED_CERT_IN_CHAIN: 'The SSL certificate is self-signed',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'The SSL certificate could not be verified',
  ERR_TLS_CERT_ALTNAME_INVALID: 'The SSL certificate is for a different hostname',
};

/** Turns a failed outboundFetch into a sentence a person can act on. */
export function describeNetworkError(error) {
  // fetch() hides the real reason in `cause`.
  const reason = error.cause ?? error;
  if (error.name === 'TimeoutError' || reason.name === 'TimeoutError') return 'Timed out';
  return NETWORK_ERRORS[reason.code] ?? (reason.message || 'The request failed').slice(0, 200);
}
