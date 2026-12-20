import { Router } from 'express';
import { publicLimiter } from '../middleware/rateLimits.js';
import { getPublicStatus } from '../services/publicStatus.js';

const router = Router();

// No sign-in here. See publicStatus.js for what may be shown.
router.get('/status/:slug', publicLimiter, async (req, res) => {
  res.json(await getPublicStatus(req.params.slug));
});

export default router;
