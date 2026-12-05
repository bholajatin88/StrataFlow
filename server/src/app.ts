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
import { limitAuthentication } from './services/auth-rate-limit.ts';
import type { AuthRateLimiter } from './services/auth-rate-limit.ts';

export function createApp(
  analyze: Analyze = analyzeText,
  auth: AuthService = createAuthService(supabaseIdentity, workspaceRepository),
  clientOrigin: string | undefined = process.env['CLIENT_ORIGIN'],
  tickets: TicketService = createTicketService(ticketRepository),
  secureCookies: string | undefined = process.env['SECURE_COOKIES'],
  registrationEnabled: string | undefined = process.env['REGISTRATION_ENABLED'],
  rateLimit: AuthRateLimiter | undefined = process.env['NODE_ENV'] === 'production' ? limitAuthentication : undefined,
) {
  if (secureCookies !== undefined && secureCookies !== 'true' && secureCookies !== 'false') {
    throw new Error('SECURE_COOKIES must be true or false.');
  }
  if (secureCookies === 'true' && (!clientOrigin || !URL.canParse(clientOrigin) || new URL(clientOrigin).protocol !== 'https:')) {
    throw new Error('SECURE_COOKIES requires an HTTPS CLIENT_ORIGIN.');
  }
  if (registrationEnabled !== undefined && registrationEnabled !== 'true' && registrationEnabled !== 'false') {
    throw new Error('REGISTRATION_ENABLED must be true or false.');
  }
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  app.use('/api', createApiRouter(analyze, auth, tickets, clientOrigin, secureCookies === 'true', registrationEnabled === 'true', rateLimit));
  app.use(errorHandler);

  return app;
}
