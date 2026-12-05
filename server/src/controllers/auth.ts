import type { CookieOptions, Request, Response } from 'express';
import { HttpError } from '../errors/http-error.ts';
import { accessCookie, readCookie, refreshCookie } from '../middleware/cookies.ts';
import { requireJson } from '../middleware/json.ts';
import { credentialsSchema, resendVerificationSchema, resetPasswordSchema, verificationSchema, workspaceSetupSchema } from '../schemas/auth.ts';
import type { AuthService } from '../services/auth.ts';
import type { IdentitySession } from '../services/identity.ts';

export function createAuthController(auth: AuthService, secureCookies: boolean) {
  const accessOptions: CookieOptions = { httpOnly: true, secure: secureCookies, sameSite: 'strict', path: '/api' };
  const refreshOptions: CookieOptions = { httpOnly: true, secure: secureCookies, sameSite: 'strict', path: '/api/auth' };
  function setSession(res: Response, session: IdentitySession): void {
    res.cookie(accessCookie, session.accessToken, { ...accessOptions, maxAge: session.expiresIn * 1000 });
    res.cookie(refreshCookie, session.refreshToken, refreshOptions);
  }
  return {
    async register(req: Request, res: Response): Promise<void> {
      requireJson(req);
      const input = credentialsSchema.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Provide a valid email and a password of 8 to 128 characters.');
      await auth.identity.register(input.data.email, input.data.password);
      res.status(202).json({ message: 'If registration is available, check your email for a verification code.' });
    },

    async verifyEmail(req: Request, res: Response): Promise<void> {
      requireJson(req);
      const input = verificationSchema.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Provide a valid email and a verification code of 6 to 10 digits.');
      await auth.identity.verifyEmail(input.data.email, input.data.code);
      res.json({ message: 'Email verified. You can now sign in.' });
    },

    async resendVerification(req: Request, res: Response): Promise<void> {
      requireJson(req);
      const input = resendVerificationSchema.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Provide a valid email address.');
      await auth.identity.resendVerification(input.data.email);
      res.status(202).json({ message: 'If the address is eligible, check your email for a verification code.' });
    },

    async requestPasswordReset(req: Request, res: Response): Promise<void> {
      requireJson(req);
      const input = resendVerificationSchema.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Provide a valid email address.');
      await auth.identity.requestPasswordReset(input.data.email);
      res.status(202).json({ message: 'If the address is eligible, check your email for a recovery link.' });
    },

    async resetPassword(req: Request, res: Response): Promise<void> {
      requireJson(req);
      const input = resetPasswordSchema.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Provide a valid recovery link and a password of 8 to 128 characters.');
      await auth.identity.resetPassword(input.data.tokenHash, input.data.password);
      res.clearCookie(accessCookie, accessOptions);
      res.clearCookie(refreshCookie, refreshOptions);
      res.json({ message: 'Password updated. Sign in with your new password.' });
    },

    async login(req: Request, res: Response): Promise<void> {
      requireJson(req);
      const input = credentialsSchema.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Provide a valid email and password.');
      const session = await auth.identity.login(input.data.email, input.data.password);
      setSession(res, session);
      res.json({ user: session.user });
    },

    async me(req: Request, res: Response): Promise<void> {
      const accessToken = readCookie(req, accessCookie);
      if (!accessToken) throw new HttpError(401, 'Sign in is required.');
      res.json(await auth.currentUser(accessToken));
    },

    async refresh(req: Request, res: Response): Promise<void> {
      const refreshToken = readCookie(req, refreshCookie);
      if (!refreshToken) throw new HttpError(401, 'Sign in is required.');
      const session = await auth.identity.refresh(refreshToken);
      setSession(res, session);
      res.json({ user: session.user });
    },

    async logout(req: Request, res: Response): Promise<void> {
      try {
        let accessToken = readCookie(req, accessCookie);
        const refreshToken = readCookie(req, refreshCookie);
        if (!accessToken && refreshToken) {
          accessToken = (await auth.identity.refresh(refreshToken)).accessToken;
        }
        if (accessToken) await auth.identity.logout(accessToken);
      } finally {
        res.clearCookie(accessCookie, accessOptions);
        res.clearCookie(refreshCookie, refreshOptions);
      }
      res.status(204).end();
    },

    async setupWorkspace(req: Request, res: Response): Promise<void> {
      const accessToken = readCookie(req, accessCookie);
      if (!accessToken) throw new HttpError(401, 'Sign in is required.');
      requireJson(req);
      const input = workspaceSetupSchema.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Provide a workspace name of 1 to 100 characters.');
      const user = await auth.identity.getUser(accessToken);
      const workspace = await auth.createFirstWorkspace(user, input.data.name);
      res.status(201).json({ workspace });
    },
  };
}
