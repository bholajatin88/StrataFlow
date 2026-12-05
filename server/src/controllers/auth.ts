import type { CookieOptions, Request, Response } from 'express';
import { HttpError } from '../errors/http-error.ts';
import { accessCookie, readCookie, refreshCookie, sessionCookie } from '../middleware/cookies.ts';
import { requireJson } from '../middleware/json.ts';
import { credentialsSchema, resendVerificationSchema, resetPasswordSchema, verificationSchema, workspaceSetupSchema } from '../schemas/auth.ts';
import { identifierSchema } from '../schemas/tickets.ts';
import type { AuthService } from '../services/auth.ts';
import type { AuthRateLimiter } from '../services/auth-rate-limit.ts';

export function createAuthController(auth: AuthService, secureCookies: boolean, rateLimit?: AuthRateLimiter) {
  const accessOptions: CookieOptions = { httpOnly: true, secure: secureCookies, sameSite: 'strict', path: '/api' };
  const refreshOptions: CookieOptions = { httpOnly: true, secure: secureCookies, sameSite: 'strict', path: '/api/auth' };
  function clearLegacyCookies(res: Response): void {
    res.clearCookie(accessCookie, accessOptions);
    res.clearCookie(refreshCookie, refreshOptions);
  }
  function clearCookies(res: Response): void {
    res.clearCookie(sessionCookie, accessOptions);
    clearLegacyCookies(res);
  }
  function requireSession(req: Request): string {
    const token = readCookie(req, sessionCookie);
    if (!token) throw new HttpError(401, 'Sign in is required.');
    return token;
  }
  return {
    async register(req: Request, res: Response): Promise<void> {
      requireJson(req);
      const input = credentialsSchema.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Provide a valid email and a password of 8 to 128 characters.');
      await rateLimit?.(input.data.email);
      await auth.identity.register(input.data.email, input.data.password);
      res.status(202).json({ message: 'If registration is available, check your email for a verification code.' });
    },

    async verifyEmail(req: Request, res: Response): Promise<void> {
      requireJson(req);
      const input = verificationSchema.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Provide a valid email and a verification code of 6 to 10 digits.');
      await rateLimit?.(input.data.email);
      await auth.identity.verifyEmail(input.data.email, input.data.code);
      res.json({ message: 'Email verified. You can now sign in.' });
    },

    async resendVerification(req: Request, res: Response): Promise<void> {
      requireJson(req);
      const input = resendVerificationSchema.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Provide a valid email address.');
      await rateLimit?.(input.data.email);
      await auth.identity.resendVerification(input.data.email);
      res.status(202).json({ message: 'If the address is eligible, check your email for a verification code.' });
    },

    async requestPasswordReset(req: Request, res: Response): Promise<void> {
      requireJson(req);
      const input = resendVerificationSchema.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Provide a valid email address.');
      await rateLimit?.(input.data.email);
      await auth.identity.requestPasswordReset(input.data.email);
      res.status(202).json({ message: 'If the address is eligible, check your email for a recovery link.' });
    },

    async resetPassword(req: Request, res: Response): Promise<void> {
      requireJson(req);
      const input = resetPasswordSchema.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Provide a valid recovery link and a password of 8 to 128 characters.');
      await auth.identity.resetPassword(input.data.tokenHash, input.data.password, (id) => auth.sessions.revokeAll(id));
      clearCookies(res);
      res.json({ message: 'Password updated. Sign in with your new password.' });
    },

    async login(req: Request, res: Response): Promise<void> {
      requireJson(req);
      const input = credentialsSchema.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Provide a valid email and password.');
      await rateLimit?.(input.data.email);
      const session = await auth.identity.login(input.data.email, input.data.password);
      let token: string;
      try {
        token = await auth.sessions.create(session, req.get('User-Agent'));
      } catch (error) {
        try {
          await auth.identity.logout(session.accessToken);
        } catch {
          console.error('Provider session revocation failed after application sign-in failed.');
          throw new HttpError(502, 'Sign-in failed and the provider session could not be revoked.');
        }
        throw error;
      }
      clearLegacyCookies(res);
      res.cookie(sessionCookie, token, { ...accessOptions, maxAge: 60 * 60 * 1000 });
      res.json({ user: session.user });
    },

    async me(req: Request, res: Response): Promise<void> {
      res.json(await auth.currentUser(requireSession(req)));
    },

    async refresh(req: Request, res: Response): Promise<void> {
      const { user } = await auth.sessions.authenticate(requireSession(req), true);
      res.json({ user });
    },

    async logout(req: Request, res: Response): Promise<void> {
      try {
        const token = readCookie(req, sessionCookie);
        if (token) await auth.sessions.logout(token);
      } finally {
        clearCookies(res);
      }
      res.status(204).end();
    },

    async setupWorkspace(req: Request, res: Response): Promise<void> {
      const token = requireSession(req);
      requireJson(req);
      const input = workspaceSetupSchema.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Provide a workspace name of 1 to 100 characters.');
      const { user } = await auth.sessions.authenticate(token);
      const workspace = await auth.createFirstWorkspace(user, input.data.name);
      res.status(201).json({ workspace });
    },

    async listSessions(req: Request, res: Response): Promise<void> {
      const { user, sessionId } = await auth.sessions.authenticate(requireSession(req));
      res.json({ sessions: await auth.sessions.list(user, sessionId) });
    },

    async revokeSession(req: Request, res: Response): Promise<void> {
      const id = identifierSchema.safeParse(req.params['sessionId']);
      if (!id.success) throw new HttpError(400, 'Invalid session ID.');
      const { user, sessionId } = await auth.sessions.authenticate(requireSession(req));
      try {
        await auth.sessions.revoke(user, id.data);
      } finally {
        if (id.data === sessionId) clearCookies(res);
      }
      res.status(204).end();
    },
  };
}
