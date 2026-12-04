import express from 'express';
import { errorHandler } from './middleware/error-handler.ts';
import { createApiRouter } from './routes/api.ts';
import { analyzeText } from './services/analysis.ts';
import type { Analyze } from './services/analysis.ts';

export function createApp(analyze: Analyze = analyzeText) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  app.use('/api', createApiRouter(analyze));
  app.use(errorHandler);

  return app;
}
