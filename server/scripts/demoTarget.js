import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

export const DEMO_TARGET_PORT = 4999;

const MINUTE_MS = 60_000;

/** Down for the first 3 minutes of every 10, so outages can be watched live. */
function paymentsAreDown() {
  return Math.floor(Date.now() / MINUTE_MS) % 10 < 3;
}

const SITES = {
  '/shop': async () => ({ status: 200, body: 'Welcome to the demo shop' }),
  '/payments': async () =>
    paymentsAreDown()
      ? { status: 500, body: 'Payments are failing' }
      : { status: 200, body: 'Payments are working' },
  '/search': async () => {
    await sleep(100 + Math.random() * 500);
    return { status: 200, body: 'Search results' };
  },
  '/reports': async () => ({ status: 503, body: 'Reports are unavailable' }),
};

/** A small server that plays the websites of the demo, and receives their alerts. */
export function startDemoTarget({ onAlert }) {
  const server = http.createServer(async (req, res) => {
    if (req.url === '/hook') {
      let body = '';
      for await (const chunk of req) body += chunk;
      onAlert(JSON.parse(body));
      res.end('ok');
      return;
    }
    const site = SITES[req.url];
    const { status, body } = site ? await site() : { status: 404, body: 'Not found' };
    res.writeHead(status, { 'content-type': 'text/plain' }).end(body);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(DEMO_TARGET_PORT, '127.0.0.1', () => resolve(server));
  });
}
