import type { AppSession, Prisma } from '@prisma/client';
import { database } from '../config/database.ts';

type NewSession = Pick<AppSession, 'identityUserId' | 'tokenHash' | 'encryptedProviderTokens' |
  'encryptionKeyId' | 'deviceLabel' | 'expiresAt'>;

export interface SessionRepository {
  create(session: NewSession): Promise<void>;
  withLockedSession<T>(
    tokenHash: string,
    operation: (session: AppSession | null, update: (data: Prisma.AppSessionUpdateInput) => Promise<void>) => Promise<T>,
  ): Promise<T>;
  list(identityUserId: string, now: Date, activeSince: Date): Promise<AppSession[]>;
  revoke(identityUserId: string, id: string, now: Date): Promise<AppSession | null>;
  revokeAll(identityUserId: string, now: Date): Promise<void>;
}

export const sessionRepository: SessionRepository = {
  async create(session) {
    await database().appSession.create({ data: session });
  },
  async withLockedSession(tokenHash, operation) {
    return database().$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "AppSession" WHERE "tokenHash" = ${tokenHash} FOR UPDATE
      `;
      const id = rows[0]?.id;
      const session = id ? await tx.appSession.findUnique({ where: { id } }) : null;
      return operation(session, async (data) => {
        if (!id) throw new Error('Cannot update a missing session.');
        await tx.appSession.update({ where: { id }, data });
      });
    }, { timeout: 30_000, maxWait: 5_000 });
  },
  async list(identityUserId, now, activeSince) {
    return database().appSession.findMany({
      where: { identityUserId, revokedAt: null, expiresAt: { gt: now }, lastActivityAt: { gt: activeSince } },
      orderBy: { lastActivityAt: 'desc' },
    });
  },
  async revoke(identityUserId, id, now) {
    return database().$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "AppSession"
        WHERE "id" = ${id} AND "identityUserId" = ${identityUserId} FOR UPDATE
      `;
      if (!rows[0]) return null;
      const session = await tx.appSession.findUnique({ where: { id } });
      if (!session || session.revokedAt) return null;
      await tx.appSession.update({
        where: { id },
        data: { revokedAt: now, encryptedProviderTokens: null, encryptionKeyId: null },
      });
      return session;
    }, { timeout: 30_000, maxWait: 5_000 });
  },
  async revokeAll(identityUserId, now) {
    await database().appSession.updateMany({
      where: { identityUserId, revokedAt: null },
      data: { revokedAt: now, encryptedProviderTokens: null, encryptionKeyId: null },
    });
  },
};
