import type { Request, Response } from 'express';
import { describeError } from '../errors/error-description.ts';
import { analysisInputSchema, analysisSchema } from '../schemas/analysis.ts';
import { AiConfigurationError } from '../services/analysis.ts';
import type { Analyze } from '../services/analysis.ts';

export function createAnalysisController(analyze: Analyze) {
  return async (req: Request, res: Response): Promise<void> => {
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
      console.error(`Analysis failed: ${describeError(error)}.`);
      res.status(502).json({ error: 'AI analysis failed. Check server logs.' });
    }
  };
}
