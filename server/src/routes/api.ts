import { Router } from 'express';
import { createAnalysisController } from '../controllers/analysis.ts';
import { createAuthRouter } from './auth.ts';
import { createTicketRouter } from './tickets.ts';
import type { Analyze } from '../services/analysis.ts';
import type { AuthService } from '../services/auth.ts';
import type { TicketService } from '../services/tickets.ts';

export function createApiRouter(
  analyze: Analyze,
  auth: AuthService,
  tickets: TicketService,
  clientOrigin: string | undefined,
) {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  router.post('/analysis', createAnalysisController(analyze));
  router.use('/auth', createAuthRouter(auth, clientOrigin));
  router.use('/workspaces/:workspaceId/tickets', createTicketRouter(auth, tickets, clientOrigin));

  return router;
}
