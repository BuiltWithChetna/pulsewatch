import { Router } from 'express';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { idParams, validate } from '../middleware/validate.js';
import {
  addStatusUpdate,
  createStatusPage,
  deleteStatusPage,
  deleteStatusUpdate,
  editStatusUpdate,
  getStatusPage,
  listStatusPages,
  updateStatusPage,
} from '../services/statusPages.js';
import {
  createStatusPageBody,
  createUpdateBody,
  editUpdateBody,
  updateParams,
  updateStatusPageBody,
} from './schemas/statusPages.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (_req, res) => {
  res.json({ pages: await listStatusPages() });
});

router.get('/:id', validate({ params: idParams }), async (req, res) => {
  res.json(await getStatusPage(req.valid.params.id));
});

router.use(requireAdmin);

router.post('/', validate({ body: createStatusPageBody }), async (req, res) => {
  res.status(201).json({ page: await createStatusPage(req.valid.body) });
});

router.patch(
  '/:id',
  validate({ params: idParams, body: updateStatusPageBody }),
  async (req, res) => {
    res.json({ page: await updateStatusPage(req.valid.params.id, req.valid.body) });
  },
);

router.delete('/:id', validate({ params: idParams }), async (req, res) => {
  await deleteStatusPage(req.valid.params.id);
  res.status(204).end();
});

router.post(
  '/:id/updates',
  validate({ params: idParams, body: createUpdateBody }),
  async (req, res) => {
    res.status(201).json({ update: await addStatusUpdate(req.valid.params.id, req.valid.body) });
  },
);

router.patch(
  '/:id/updates/:updateId',
  validate({ params: updateParams, body: editUpdateBody }),
  async (req, res) => {
    const { id, updateId } = req.valid.params;
    res.json({ update: await editStatusUpdate(id, updateId, req.valid.body) });
  },
);

router.delete('/:id/updates/:updateId', validate({ params: updateParams }), async (req, res) => {
  await deleteStatusUpdate(req.valid.params.id, req.valid.params.updateId);
  res.status(204).end();
});

export default router;
