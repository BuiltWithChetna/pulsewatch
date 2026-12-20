import net from 'node:net';
import tls from 'node:tls';
import { Monitor } from '../models/Monitor.js';
import { assertAllowedUrl, bareHostname, guardedLookup } from '../utils/outbound.js';

const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;

/** Opens a TLS connection and returns the date the server's certificate expires. */
export function readCertificateExpiry(address) {
  const url = new URL(address);
  assertAllowedUrl(url);
  const host = bareHostname(url);

  return new Promise((resolve, reject) => {
    const socket = tls.connect(
      {
        host,
        port: Number(url.port) || 443,
        // Tells a server that hosts many sites which certificate to show.
        servername: net.isIP(host) ? undefined : host,
        lookup: guardedLookup,
        // Expired certificates must be readable too. Nothing is sent over this
        // connection; the real check in checker.js does verify certificates.
        rejectUnauthorized: false,
      },
      () => {
        const expiresAt = new Date(socket.getPeerCertificate().valid_to);
        socket.destroy();
        resolve(expiresAt);
      },
    );
    socket.setTimeout(TIMEOUT_MS, () => socket.destroy(new Error('Timed out')));
    socket.once('error', reject);
  });
}

/** Updates the expiry date of an https monitor, once a day unless forced. */
export async function refreshCertificate(monitor, { force = false } = {}) {
  if (!monitor.url.startsWith('https:')) return;
  const age = Date.now() - (monitor.sslCheckedAt?.getTime() ?? 0);
  if (!force && age < CHECK_EVERY_MS) return;

  let sslExpiresAt;
  try {
    sslExpiresAt = await readCertificateExpiry(monitor.url);
  } catch {
    // The site is unreachable, which the normal check reports. Try again next time.
    return;
  }
  // Matching the URL avoids storing this date if the monitor was just moved elsewhere.
  await Monitor.updateOne(
    { _id: monitor.id, url: monitor.url },
    { sslExpiresAt, sslCheckedAt: new Date() },
  );
}
