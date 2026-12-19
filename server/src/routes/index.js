import { Router } from 'express';
import mongoose from '../config/mongoose.js';
import { requireAuth } from '../middleware/auth.js';
import { getDashboard } from '../services/stats.js';
import authRoutes from './auth.js';
import channelRoutes from './channels.js';
import maintenanceRoutes from './maintenance.js';
import monitorRoutes from './monitors.js';
import publicRoutes from './public.js';
import statusPageRoutes from './statusPages.js';
import userRoutes from './users.js';

const CONNECTED = 1;

const router = Router();

router.get('/health', (_req, res) => {
  const dbReady = mongoose.connection.readyState === CONNECTED;
  res.status(dbReady ? 200 : 503).json({
    status: dbReady ? 'ok' : 'unavailable',
    database: dbReady ? 'connected' : 'disconnected',
    uptimeSeconds: Math.round(process.uptime()),
  });
});

router.get('/dashboard', requireAuth, async (_req, res) => {
  res.json(await getDashboard());
});

router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/monitors', monitorRoutes);
router.use('/channels', channelRoutes);
router.use('/maintenance', maintenanceRoutes);
router.use('/status-pages', statusPageRoutes);
router.use('/public', publicRoutes);

export default router;
