import { Router } from 'express';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { outboundLimiter } from '../middleware/rateLimits.js';
import { idParams, validate } from '../middleware/validate.js';
import {
  createChannel,
  deleteChannel,
  listChannels,
  testChannel,
  updateChannel,
} from '../services/channels.js';
import { createChannelBody, updateChannelBody } from './schemas/channels.js';

const router = Router();
router.use(requireAuth);

// Members may see channels, because they choose them when editing a monitor.
router.get('/', async (_req, res) => {
  res.json({ channels: await listChannels() });
});

router.use(requireAdmin);

router.post('/', validate({ body: createChannelBody }), async (req, res) => {
  res.status(201).json({ channel: await createChannel(req.valid.body) });
});

router.patch('/:id', validate({ params: idParams, body: updateChannelBody }), async (req, res) => {
  res.json({ channel: await updateChannel(req.valid.params.id, req.valid.body) });
});

router.delete('/:id', validate({ params: idParams }), async (req, res) => {
  await deleteChannel(req.valid.params.id);
  res.status(204).end();
});

router.post('/:id/test', outboundLimiter, validate({ params: idParams }), async (req, res) => {
  await testChannel(req.valid.params.id);
  res.json({ delivered: true });
});

export default router;
