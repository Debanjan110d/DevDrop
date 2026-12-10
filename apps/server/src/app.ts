import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import healthRoutes from './api/routes/health.js';
import pairingRoutes from './api/routes/pairing.js';
import devicesRoutes from './api/routes/devices.js';
import transfersRoutes from './api/routes/transfers.js';
import { errorHandler } from './api/middleware/errorHandler.js';
import { logger } from './utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp(): express.Application {
  const app = express();
  app.disable('x-powered-by');

  // Basic security headers, permissive enough for local network PWA
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );

  // CORS allowing all local network clients and dev servers
  app.use(
    cors({
      origin: true,
      credentials: true,
    })
  );

  // Body parsers
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Lightweight request logger (skip noisy health/status polls and static asset fetches)
  app.use((req, _res, next) => {
    if (
      req.url !== '/health' &&
      req.url !== '/api/health' &&
      req.url !== '/api/server/status' &&
      !req.url.startsWith('/assets/')
    ) {
      logger.info(`${req.method} ${req.url}`);
    }
    next();
  });

  // Mount API routes
  app.use('/health', healthRoutes);
  app.use('/api', healthRoutes);
  app.use('/api', pairingRoutes);
  app.use('/api', devicesRoutes);
  app.use('/api', transfersRoutes);

  // Serve static web dashboard if built (long cache for hashed assets, revalidated HTML)
  const webDistPath = path.resolve(__dirname, '../../web/dist');
  if (fs.existsSync(webDistPath)) {
    app.use(
      express.static(webDistPath, {
        etag: true,
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
          } else if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=3600');
          }
        },
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
        return next();
      }
      res.sendFile(path.join(webDistPath, 'index.html'));
    });
  }

  // Global error handler
  app.use(errorHandler);

  return app;
}

