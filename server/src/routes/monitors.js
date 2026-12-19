import { Router } from 'express';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { outboundLimiter } from '../middleware/rateLimits.js';
import { idParams, validate } from '../middleware/validate.js';
import { checkNow } from '../services/monitorRunner.js';
import {
  createMonitor,
  deleteMonitor,
  getMonitor,
  listChecks,
  listMonitors,
  listOutages,
  pauseMonitor,
  resumeMonitor,
  updateMonitor,
} from '../services/monitors.js';
import { getMonitorStats } from '../services/stats.js';
import {
  createMonitorBody,
  listChecksQuery,
  statsQuery,
  updateMonitorBody,
} from './schemas/monitors.js';

const router = Router();
router.use(requireAuth);

const withId = validate({ params: idParams });

router.get('/', async (_req, res) => {
  res.json({ monitors: await listMonitors() });
});

router.post('/', validate({ body: createMonitorBody }), async (req, res) => {
  res.status(201).json({ monitor: await createMonitor(req.valid.body, req.user.id) });
});

router.get('/:id', withId, async (req, res) => {
  res.json({ monitor: await getMonitor(req.valid.params.id) });
});

router.patch('/:id', validate({ params: idParams, body: updateMonitorBody }), async (req, res) => {
  res.json({ monitor: await updateMonitor(req.valid.params.id, req.valid.body) });
});

router.delete('/:id', requireAdmin, withId, async (req, res) => {
  await deleteMonitor(req.valid.params.id);
  res.status(204).end();
});

router.post('/:id/pause', withId, async (req, res) => {
  res.json({ monitor: await pauseMonitor(req.valid.params.id) });
});

router.post('/:id/resume', withId, async (req, res) => {
  res.json({ monitor: await resumeMonitor(req.valid.params.id) });
});

router.post('/:id/check-now', outboundLimiter, withId, async (req, res) => {
  const { id } = req.valid.params;
  const result = await checkNow(id);
  res.json({ result, monitor: await getMonitor(id) });
});

router.get(
  '/:id/checks',
  validate({ params: idParams, query: listChecksQuery }),
  async (req, res) => {
    res.json(await listChecks(req.valid.params.id, req.valid.query));
  },
);

router.get(
  '/:id/stats',
  validate({ params: idParams, query: statsQuery }),
  async (req, res) => {
    res.json(await getMonitorStats(req.valid.params.id, req.valid.query));
  },
);

router.get('/:id/outages', withId, async (req, res) => {
  res.json({ outages: await listOutages(req.valid.params.id) });
});

export default router;
