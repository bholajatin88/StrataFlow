import express from 'express';
import { errorHandler } from './middleware/error-handler.ts';
import { createApiRouter } from './routes/api.ts';
import { workspaceRepository } from './repositories/workspaces.ts';
import { ticketRepository } from './repositories/tickets.ts';
import { analyzeText } from './services/analysis.ts';
import type { Analyze } from './services/analysis.ts';
import { createAuthService } from './services/auth.ts';
import type { AuthService } from './services/auth.ts';
import { supabaseIdentity } from './services/supabase-identity.ts';
import { createTicketService } from './services/tickets.ts';
import type { TicketService } from './services/tickets.ts';

export function createApp(
  analyze: Analyze = analyzeText,
  auth: AuthService = createAuthService(supabaseIdentity, workspaceRepository),
  clientOrigin: string | undefined = process.env['CLIENT_ORIGIN'],
  tickets: TicketService = createTicketService(ticketRepository),
) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  app.use('/api', createApiRouter(analyze, auth, tickets, clientOrigin));
  app.use(errorHandler);

  return app;
}
