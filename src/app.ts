import compression from 'compression';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/error.middleware';
import { ApiError } from './utils/errors';
import authRoutes from './routes/auth.routes';
import financeRoutes from './routes/finance.routes';
import insightsRoutes from './routes/insights.routes';
import materialsRoutes from './routes/materials.routes';
import projectsRoutes from './routes/projects.routes';
import sectionsRoutes from './routes/sections.routes';
import storageRoutes from './routes/storage.routes';
import workRoutes from './routes/work.routes';
import workersRoutes from './routes/workers.routes';

export function isOriginAllowed(origin: string | undefined, allowedList: string[]): boolean {
  // Native mobile apps (Android/iOS/Expo Go) do not send a browser Origin header
  if (!origin || origin === 'null') return true;
  if (allowedList.includes('*')) return true;
  for (const pattern of allowedList) {
    if (pattern === origin) return true;
    if (pattern.includes('*')) {
      const escaped: string = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
      if (new RegExp(`^${escaped}$`).test(origin)) return true;
    }
  }
  return false;
}

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());

  const allowedOrigins = env.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (env.NODE_ENV === 'test' || isOriginAllowed(origin, allowedOrigins)) {
          callback(null, true);
          return;
        }
        callback(new ApiError(403, `Origin not allowed by CORS: ${origin}`, 'CORS_NOT_ALLOWED'));
      },
      credentials: true,
    })
  );

  app.use(compression());
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  if (env.NODE_ENV !== 'test') {
    app.use(
      rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 400,
        standardHeaders: true,
        legacyHeaders: false,
      })
    );
  }

  app.get('/', (_req, res) => {
    res.json({
      success: true,
      service: 'BuildLedger House Construction API',
      status: 'ok',
      health: '/health',
      apiPrefix: env.API_PREFIX,
    });
  });

  app.get('/health', (_req, res) => {
    res.json({ success: true, status: 'ok', timestamp: new Date().toISOString() });
  });

  const apiPrefix = env.API_PREFIX;
  app.use(`${apiPrefix}/auth`, authRoutes);
  app.use(`${apiPrefix}/projects`, projectsRoutes);
  app.use(`${apiPrefix}/projects/:projectId/sections`, sectionsRoutes);
  app.use(`${apiPrefix}/projects/:projectId`, workRoutes);
  app.use(`${apiPrefix}/projects/:projectId`, workersRoutes);
  app.use(`${apiPrefix}/projects/:projectId`, materialsRoutes);
  app.use(`${apiPrefix}/projects/:projectId`, financeRoutes);
  app.use(`${apiPrefix}/projects/:projectId`, insightsRoutes);
  app.use(apiPrefix, storageRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
