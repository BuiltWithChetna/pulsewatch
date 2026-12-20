import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { idParams, objectId, validate } from '../middleware/validate.js';
import { createMaintenance, deleteMaintenance, listMaintenance } from '../services/maintenance.js';

const dateTime = z.iso
  .datetime({ offset: true, error: 'Enter a date and time' })
  .transform((value) => new Date(value));

const createMaintenanceBody = z.object({
  monitors: z.array(objectId).min(1, 'Choose at least one monitor').max(500),
  startsAt: dateTime,
  endsAt: dateTime,
  note: z.string().trim().max(300, 'Use at most 300 characters').default(''),
});

const router = Router();
router.use(requireAuth);

router.get('/', async (_req, res) => {
  res.json({ maintenance: await listMaintenance() });
});

router.post('/', requireAdmin, validate({ body: createMaintenanceBody }), async (req, res) => {
  res.status(201).json({ maintenance: await createMaintenance(req.valid.body, req.user.id) });
});

router.delete('/:id', requireAdmin, validate({ params: idParams }), async (req, res) => {
  await deleteMaintenance(req.valid.params.id);
  res.status(204).end();
});

export default router;
