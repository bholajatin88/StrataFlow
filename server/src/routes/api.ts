import { Router } from 'express';
import { createAnalysisController } from '../controllers/analysis.ts';
import { createAuthRouter } from './auth.ts';
import { createTicketRouter } from './tickets.ts';
import type { Analyze } from '../services/analysis.ts';
import type { AuthService } from '../services/auth.ts';
import type { TicketService } from '../services/tickets.ts';
import type { AuthRateLimiter } from '../services/auth-rate-limit.ts';

export function createApiRouter(
  analyze: Analyze,
  auth: AuthService,
  tickets: TicketService,
  clientOrigin: string | undefined,
  secureCookies: boolean,
  registrationEnabled: boolean,
  rateLimit?: AuthRateLimiter,
) {
  const router = Router();
  const expiryValue = process.env['VERIFICATION_CODE_EXPIRY_SECONDS'];
  const verificationCodeExpirySeconds = expiryValue === undefined ? 600 : Number(expiryValue);
  if ((expiryValue !== undefined && !/^[1-9]\d*$/.test(expiryValue)) ||
    !Number.isSafeInteger(verificationCodeExpirySeconds)) {
    throw new Error('VERIFICATION_CODE_EXPIRY_SECONDS must be a positive integer.');
  }

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  router.get('/auth/settings', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ verificationCodeExpirySeconds });
  });
  if (process.env['NODE_ENV'] !== 'production') {
    router.post('/analysis', createAnalysisController(analyze));
  }
  router.use('/auth', createAuthRouter(auth, clientOrigin, secureCookies, registrationEnabled, rateLimit));
  router.use('/workspaces/:workspaceId/tickets', createTicketRouter(auth, tickets, clientOrigin));

  return router;
}
