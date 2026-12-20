import { z } from 'zod';
import { CHANNEL_KINDS } from '../../models/Channel.js';
import { httpUrl, requiredName } from './common.js';

export const createChannelBody = z.object({
  name: requiredName,
  kind: z.enum(CHANNEL_KINDS, 'Choose a type'),
  url: httpUrl,
});

export const updateChannelBody = createChannelBody.partial();
