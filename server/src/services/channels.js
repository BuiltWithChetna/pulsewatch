import { Channel } from '../models/Channel.js';
import { Monitor } from '../models/Monitor.js';
import { HttpError } from '../utils/HttpError.js';
import { deliver } from './notifier.js';

/** The address stays on the server. Only the site it belongs to is shown. */
function presentChannel(channel) {
  return { ...channel.toJSON(), url: `${new URL(channel.url).origin}/••••••••` };
}

async function findChannel(id) {
  const channel = await Channel.findById(id);
  if (!channel) throw new HttpError(404, 'Channel not found.');
  return channel;
}

export async function listChannels() {
  const channels = await Channel.find().sort({ name: 1 });
  return channels.map(presentChannel);
}

export async function createChannel(fields) {
  return presentChannel(await Channel.create(fields));
}

export async function updateChannel(id, fields) {
  const channel = await findChannel(id);
  channel.set(fields);
  await channel.save();
  return presentChannel(channel);
}

export async function deleteChannel(id) {
  const { deletedCount } = await Channel.deleteOne({ _id: id });
  if (deletedCount === 0) throw new HttpError(404, 'Channel not found.');
  await Monitor.updateMany({ channels: id }, { $pull: { channels: id } });
}

export async function testChannel(id) {
  const channel = await findChannel(id);
  try {
    await deliver(channel, { type: 'test' });
  } catch (error) {
    throw new HttpError(502, `The test message was not delivered. ${error.message}.`);
  }
}
