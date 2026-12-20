import mongoose from '../config/mongoose.js';

export const CHANNEL_KINDS = ['slack', 'discord', 'webhook'];

const channelSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    kind: { type: String, enum: CHANNEL_KINDS, required: true },
    // Anyone who knows this address can post to the channel, so treat it as a secret.
    url: { type: String, required: true, trim: true },
  },
  { timestamps: true },
);

export const Channel = mongoose.model('Channel', channelSchema);
