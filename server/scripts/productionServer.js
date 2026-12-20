import { spawn } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const SERVER_FILE = fileURLToPath(new URL('../src/server.js', import.meta.url));
const START_TIMEOUT_MS = 30_000;

/** Asks the system for an unused port, so a test never talks to another program. */
export async function findFreePort() {
  const probe = net.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

/** Starts the app as its own process in production mode, for the smoke and browser tests. */
export function spawnServer(settings) {
  const child = spawn(process.execPath, [SERVER_FILE], {
    env: { ...process.env, NODE_ENV: 'production', ...settings },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Without this, a test that crashes would leave its server running.
  process.once('exit', () => child.kill());

  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk;
  });
  child.stderr.on('data', (chunk) => {
    output += chunk;
  });
  const exited = once(child, 'exit').then(([code]) => code);

  return {
    exited,
    getOutput: () => output,
    async stop() {
      child.kill('SIGTERM');
      return exited;
    },
  };
}

export async function waitUntilReady(url, server) {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const response = await fetch(`${url}/api/health`).catch(() => null);
    if (response?.ok) return;
    await sleep(200);
  }
  await server.stop();
  throw new Error(`The server did not start:\n${server.getOutput()}`);
}
