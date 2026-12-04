import cookieParser from 'cookie-parser';
import { Router } from 'express';
import { createAuthController } from '../controllers/auth.ts';
import { authOrigin } from '../middleware/auth-origin.ts';
import type { AuthService } from '../services/auth.ts';

export function createAuthRouter(auth: AuthService, clientOrigin: string | undefined) {
  const router = Router();
  const controller = createAuthController(auth);

  router.use(authOrigin(clientOrigin));
  router.use(cookieParser());
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.post('/register', controller.register);
  router.post('/verify-email', controller.verifyEmail);
  router.post('/resend-verification', controller.resendVerification);
  router.post('/login', controller.login);
  router.get('/me', controller.me);
  router.post('/refresh', controller.refresh);
  router.post('/logout', controller.logout);
  router.post('/workspace', controller.setupWorkspace);
  return router;
}
