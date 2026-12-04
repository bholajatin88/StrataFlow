import { Router } from 'express';
import { createAnalysisController } from '../controllers/analysis.ts';
import type { Analyze } from '../services/analysis.ts';

export function createApiRouter(analyze: Analyze) {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  router.post('/analysis', createAnalysisController(analyze));

  return router;
}
