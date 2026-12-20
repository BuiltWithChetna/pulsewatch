import { Channel } from '../models/Channel.js';
import { describeNetworkError, outboundFetch } from '../utils/outbound.js';

const DELIVERY_TIMEOUT_MS = 5000;
const COLORS = { down: 0xdc2626, recovered: 0x16a34a, test: 0x0f766e };

function formatDuration(ms) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function describeEvent({ type, monitor, outage }) {
  if (type === 'down') {
    return {
      title: `DOWN: ${monitor.name}`,
      text: `${outage.firstError}\nFailing since ${outage.startedAt.toISOString()}`,
    };
  }
  if (type === 'recovered') {
    const duration = formatDuration(outage.resolvedAt - outage.startedAt);
    return { title: `RECOVERED: ${monitor.name}`, text: `It was down for ${duration}.` };
  }
  return {
    title: 'Test message from PulseWatch',
    text: 'This channel is set up correctly.',
  };
}

// Slack reads <...> as links and mentions, so a monitor named "<!channel>" would ping everyone.
function escapeSlack(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** Builds the request body in the format each kind of channel expects. */
export function buildPayload(kind, event) {
  const { title, text } = describeEvent(event);
  if (kind === 'slack') {
    return { text: `*${escapeSlack(title)}*\n${escapeSlack(text)}` };
  }
  if (kind === 'discord') {
    return {
      embeds: [{ title, description: text, color: COLORS[event.type] }],
      allowed_mentions: { parse: [] },
    };
  }

  const { type, monitor, outage } = event;
  return {
    event: type,
    title,
    text,
    monitor: monitor ? { id: monitor.id, name: monitor.name, url: monitor.url } : null,
    outage: outage
      ? {
          id: outage.id,
          startedAt: outage.startedAt,
          resolvedAt: outage.resolvedAt ?? null,
          error: outage.firstError,
        }
      : null,
  };
}

/** Sends one message. Throws an Error with a readable message when it is not accepted. */
export async function deliver(channel, event) {
  let response;
  try {
    response = await outboundFetch(channel.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(buildPayload(channel.kind, event)),
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
      followRedirect: () => false,
    });
  } catch (error) {
    throw new Error(describeNetworkError(error), { cause: error });
  }
  await response.body?.cancel();
  if (!response.ok) throw new Error(`The channel answered with status ${response.status}`);
}

async function notifyChannels(event) {
  const channels = await Channel.find({ _id: { $in: event.monitor.channels } });
  await Promise.all(
    channels.map(async (channel) => {
      try {
        await deliver(channel, event);
      } catch (error) {
        console.error(`Could not notify channel "${channel.name}": ${error.message}`);
      }
    }),
  );
}

const pending = new Set();

/** Notifies without making the caller wait. Failures are logged, never thrown. */
export function notifyInBackground(event) {
  const job = notifyChannels(event)
    .catch((error) => console.error('Could not send notifications:', error))
    .finally(() => pending.delete(job));
  pending.add(job);
}

/** Resolves once every notification has been sent or has failed. Used on shutdown. */
export async function flushNotifications() {
  await Promise.all(pending);
}
