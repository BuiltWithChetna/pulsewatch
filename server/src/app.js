import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { apiNotFound, errorHandler } from './middleware/errors.js';
import apiRoutes from './routes/index.js';

const CLIENT_DIST = fileURLToPath(new URL('../../client/dist', import.meta.url));

/** Serves the built React app, and index.html for every client-side route. */
function serveClient(app) {
  if (!existsSync(CLIENT_DIST)) return;
  app.use(express.static(CLIENT_DIST));
  app.get('/{*path}', (_req, res) => {
    res.sendFile('index.html', { root: CLIENT_DIST });
  });
}

export function createApp() {
  const app = express();
  app.set('trust proxy', env.trustProxy);

  app.use(
    helmet({
      contentSecurityPolicy: {
        // Self-hosted installs often run on plain http inside a network, where
        // upgrading every request to https would stop the page from loading.
        directives: { upgradeInsecureRequests: null },
      },
    }),
  );
  if (!env.isTest) app.use(morgan(env.isProduction ? 'combined' : 'dev'));
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', apiRoutes);
  app.use('/api', apiNotFound);
  serveClient(app);
  app.use(errorHandler);

  return app;
}
