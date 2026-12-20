import { describeNetworkError, outboundFetch } from '../utils/outbound.js';

// A page larger than this is searched only up to this point.
const MAX_BODY_BYTES = 1024 * 1024;

function isExpectedStatus(monitor, status) {
  return status >= monitor.expectedStatus.min && status <= monitor.expectedStatus.max;
}

async function readBody(response) {
  if (!response.body) return '';
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    chunks.push(chunk);
    size += chunk.length;
    if (size >= MAX_BODY_BYTES) break;
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Returns why the response is not acceptable, or null when it is. */
async function findProblem(monitor, response) {
  if (!isExpectedStatus(monitor, response.status)) {
    const { min, max } = monitor.expectedStatus;
    const expected = min === max ? `${min}` : `${min}-${max}`;
    return `Got status ${response.status}, expected ${expected}`;
  }
  if (monitor.keyword && !(await readBody(response)).includes(monitor.keyword)) {
    return `The response does not contain "${monitor.keyword}"`;
  }
  return null;
}

/**
 * Contacts a monitor's URL once. Never throws: a failed request is a result.
 *
 * @returns {Promise<{at: Date, ok: boolean, statusCode: number|null,
 *   latencyMs: number|null, error: string|null}>}
 */
export async function runCheck(monitor) {
  const at = new Date();
  const start = performance.now();
  try {
    const response = await outboundFetch(monitor.url, {
      method: monitor.method,
      headers: Object.fromEntries(monitor.headers.map(({ name, value }) => [name, value])),
      signal: AbortSignal.timeout(monitor.timeoutMs),
      // Someone who expects a 301 wants to see the 301, not where it leads.
      followRedirect: (status) => !isExpectedStatus(monitor, status),
    });
    const latencyMs = Math.round(performance.now() - start);
    const error = await findProblem(monitor, response);
    // Frees the connection when the body was not read.
    if (response.body && !response.bodyUsed) await response.body.cancel();
    return { at, ok: !error, statusCode: response.status, latencyMs, error };
  } catch (error) {
    return {
      at,
      ok: false,
      statusCode: null,
      latencyMs: null,
      error: describeNetworkError(error),
    };
  }
}
