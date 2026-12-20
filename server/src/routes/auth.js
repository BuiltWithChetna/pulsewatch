import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { loginLimiter } from '../middleware/rateLimits.js';
import { validate } from '../middleware/validate.js';
import { changePassword, login, needsSetup, registerFirstAdmin } from '../services/auth.js';
import { changePasswordBody, loginBody, registerBody } from './schemas/users.js';

const router = Router();

router.get('/setup-status', async (_req, res) => {
  res.json({ needsSetup: await needsSetup() });
});

router.post('/register', loginLimiter, validate({ body: registerBody }), async (req, res) => {
  res.status(201).json(await registerFirstAdmin(req.valid.body));
});

router.post('/login', loginLimiter, validate({ body: loginBody }), async (req, res) => {
  res.json(await login(req.valid.body));
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.post(
  '/change-password',
  requireAuth,
  loginLimiter,
  validate({ body: changePasswordBody }),
  async (req, res) => {
    res.json(await changePassword(req.user.id, req.valid.body));
  },
);

export default router;
