import { Router } from 'express';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { idParams, validate } from '../middleware/validate.js';
import { createUser, deleteUser, listUsers, updateUser } from '../services/users.js';
import { createUserBody, updateUserBody } from './schemas/users.js';

const router = Router();
router.use(requireAuth, requireAdmin);

router.get('/', async (_req, res) => {
  res.json({ users: await listUsers() });
});

router.post('/', validate({ body: createUserBody }), async (req, res) => {
  res.status(201).json({ user: await createUser(req.valid.body) });
});

router.patch('/:id', validate({ params: idParams, body: updateUserBody }), async (req, res) => {
  res.json({ user: await updateUser(req.valid.params.id, req.valid.body) });
});

router.delete('/:id', validate({ params: idParams }), async (req, res) => {
  await deleteUser(req.valid.params.id);
  res.status(204).end();
});

export default router;
