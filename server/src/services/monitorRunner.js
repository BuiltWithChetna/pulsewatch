import { HttpError } from '../utils/HttpError.js';
import { runCheck } from './checker.js';
import { findMonitor } from './monitors.js';
import { notifyInBackground } from './notifier.js';
import { refreshCertificate } from './sslCheck.js';
import { recordCheck } from './stateMachine.js';

/** One complete check: contact the target, then store and act on the result. */
export async function runMonitor(monitor, { forceCertificate = false } = {}) {
  const result = await runCheck(monitor);
  const change = await recordCheck(monitor.id, result);
  if (change) notifyInBackground(change);
  await refreshCertificate(monitor, { force: forceCertificate });
  return result;
}

/** The "Check now" button. Also re-reads the certificate, to confirm a renewal. */
export async function checkNow(id) {
  const monitor = await findMonitor(id);
  if (monitor.paused) throw new HttpError(409, 'Resume this monitor before checking it.');
  return runMonitor(monitor, { forceCertificate: true });
}
