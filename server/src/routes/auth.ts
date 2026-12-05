import cookieParser from 'cookie-parser';
import { Router } from 'express';
import { createAuthController } from '../controllers/auth.ts';
import { authOrigin } from '../middleware/auth-origin.ts';
import { HttpError } from '../errors/http-error.ts';
import type { AuthService } from '../services/auth.ts';
import type { AuthRateLimiter } from '../services/auth-rate-limit.ts';

export function createAuthRouter(auth: AuthService, clientOrigin: string | undefined, secureCookies: boolean, registrationEnabled: boolean, rateLimit?: AuthRateLimiter) {
  const router = Router();
  const controller = createAuthController(auth, secureCookies, rateLimit);

  router.use(authOrigin(clientOrigin));
  router.use(cookieParser());
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.post('/register', (req, res, next) => {
    if (!registrationEnabled) {
      next(new HttpError(403, 'Registration is currently disabled.'));
      return;
    }
    return controller.register(req, res);
  });
  router.post('/verify-email', controller.verifyEmail);
  router.post('/resend-verification', controller.resendVerification);
  router.post('/request-password-reset', controller.requestPasswordReset);
  router.post('/reset-password', controller.resetPassword);
  router.post('/login', controller.login);
  router.get('/me', controller.me);
  router.post('/refresh', controller.refresh);
  router.post('/logout', controller.logout);
  router.get('/sessions', controller.listSessions);
  router.delete('/sessions/:sessionId', controller.revokeSession);
  router.post('/workspace', controller.setupWorkspace);
  return router;
}
