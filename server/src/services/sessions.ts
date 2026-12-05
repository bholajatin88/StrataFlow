import type { AppSession } from '@prisma/client';
import { HttpError } from '../errors/http-error.ts';
import type { SessionRepository } from '../repositories/sessions.ts';
import type { Identity, IdentityProvider, IdentitySession } from './identity.ts';
import {
  decryptProviderTokens, encryptProviderTokens, hashSessionToken, newSessionToken,
} from './session-crypto.ts';

const idleMilliseconds = 30 * 60 * 1000;
const lifetimeMilliseconds = 60 * 60 * 1000;
const keyId = 'v1';

export function createSessionService(identity: IdentityProvider, repository: SessionRepository) {
  async function revokeProvider(session: AppSession): Promise<void> {
    if (!session.encryptedProviderTokens || session.encryptionKeyId !== keyId) {
      throw new HttpError(503, 'Application session ended, but provider credentials could not be revoked.');
    }
    try {
      const tokens = decryptProviderTokens(session.encryptedProviderTokens);
      const accessToken = tokens.accessExpiresAt > Date.now()
        ? tokens.accessToken
        : (await identity.refresh(tokens.refreshToken)).accessToken;
      await identity.logout(accessToken);
    } catch {
      console.error('Provider session revocation failed after the application session was revoked.');
      throw new HttpError(502, 'Application session ended, but provider session revocation failed.');
    }
  }

  return {
    async create(providerSession: IdentitySession, userAgent: string | undefined): Promise<string> {
      const now = Date.now();
      const token = newSessionToken();
      const deviceLabel = userAgent?.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 200) || null;
      await repository.create({
        identityUserId: providerSession.user.id,
        tokenHash: hashSessionToken(token),
        encryptedProviderTokens: encryptProviderTokens({
          accessToken: providerSession.accessToken,
          refreshToken: providerSession.refreshToken,
          accessExpiresAt: now + providerSession.expiresIn * 1000,
        }),
        encryptionKeyId: keyId,
        deviceLabel,
        expiresAt: new Date(now + lifetimeMilliseconds),
      });
      return token;
    },

    async authenticate(token: string, forceRefresh = false): Promise<{ user: Identity; sessionId: string }> {
      return repository.withLockedSession(hashSessionToken(token), async (session, update) => {
        const now = Date.now();
        if (!session || session.revokedAt || session.expiresAt.getTime() <= now ||
          session.lastActivityAt.getTime() + idleMilliseconds <= now) {
          throw new HttpError(401, 'Session is invalid or expired.');
        }
        if (!session.encryptedProviderTokens || session.encryptionKeyId !== keyId) {
          throw new HttpError(503, 'Stored session credentials are invalid.');
        }
        let tokens = decryptProviderTokens(session.encryptedProviderTokens);
        let rotated = false;
        let user: Identity;
        if (forceRefresh || tokens.accessExpiresAt <= now + 60_000) {
          const refreshed = await identity.refresh(tokens.refreshToken);
          if (refreshed.user.id !== session.identityUserId) {
            throw new HttpError(401, 'Session is invalid or expired.');
          }
          tokens = {
            accessToken: refreshed.accessToken,
            refreshToken: refreshed.refreshToken,
            accessExpiresAt: Date.now() + refreshed.expiresIn * 1000,
          };
          rotated = true;
          user = refreshed.user;
        } else {
          user = await identity.getUser(tokens.accessToken);
        }
        if (user.id !== session.identityUserId) throw new HttpError(401, 'Session is invalid or expired.');
        const checkedAt = Date.now();
        if (session.expiresAt.getTime() <= checkedAt ||
          session.lastActivityAt.getTime() + idleMilliseconds <= checkedAt) {
          throw new HttpError(401, 'Session is invalid or expired.');
        }
        await update({
          lastActivityAt: new Date(checkedAt),
          ...(rotated ? { encryptedProviderTokens: encryptProviderTokens(tokens) } : {}),
        });
        return { user, sessionId: session.id };
      });
    },

    async list(user: Identity, currentId: string) {
      const now = Date.now();
      const sessions = await repository.list(user.id, new Date(now), new Date(now - idleMilliseconds));
      return sessions.map((session) => ({
        id: session.id,
        deviceLabel: session.deviceLabel,
        createdAt: session.createdAt,
        lastActivityAt: session.lastActivityAt,
        expiresAt: session.expiresAt,
        current: session.id === currentId,
      }));
    },

    async revoke(user: Identity, id: string): Promise<void> {
      const session = await repository.revoke(user.id, id, new Date());
      if (!session) throw new HttpError(404, 'Session not found.');
      await revokeProvider(session);
    },

    async logout(token: string): Promise<void> {
      const session = await repository.withLockedSession(hashSessionToken(token), async (current, update) => {
        if (!current || current.revokedAt) return null;
        const previous = { ...current };
        await update({ revokedAt: new Date(), encryptedProviderTokens: null, encryptionKeyId: null });
        return previous;
      });
      if (session) await revokeProvider(session);
    },

    async revokeAll(identityUserId: string): Promise<void> {
      await repository.revokeAll(identityUserId, new Date());
    },
  };
}

export type SessionService = ReturnType<typeof createSessionService>;
