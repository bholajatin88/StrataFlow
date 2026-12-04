import express from 'express';
import type { Analyze } from './analysis.ts';
import { AiConfigurationError, analysisInputSchema, analysisSchema, analyzeText } from './analysis.ts';

export function createApp(analyze: Analyze = analyzeText) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.post('/api/analysis', async (req, res) => {
    if (!req.is('application/json')) {
      res.status(415).json({ error: 'Content-Type must be application/json.' });
      return;
    }

    const input = analysisInputSchema.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: 'Provide text between 1 and 10,000 characters.' });
      return;
    }

    try {
      const result = analysisSchema.parse(await analyze(input.data.text));
      res.json(result);
    } catch (error) {
      if (error instanceof AiConfigurationError) {
        res.status(503).json({ error: error.message });
        return;
      }
      console.error('Analysis failed:', error);
      res.status(502).json({ error: 'AI analysis failed. Check server logs.' });
    }
  });

  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (error instanceof SyntaxError && 'body' in error) {
      res.status(400).json({ error: 'Invalid JSON.' });
      return;
    }
    if (typeof error === 'object' && error !== null && 'status' in error && error.status === 413) {
      res.status(413).json({ error: 'Request body is too large.' });
      return;
    }
    console.error('Request failed:', error);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}
