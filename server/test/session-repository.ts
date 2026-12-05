import type { AppSession, Prisma } from '@prisma/client';
import type { SessionRepository } from '../src/repositories/sessions.ts';

export class TestSessionRepository implements SessionRepository {
  readonly records = new Map<string, AppSession>();
  private readonly locks = new Map<string, Promise<void>>();

  async create(input: Parameters<SessionRepository['create']>[0]): Promise<void> {
    const now = new Date();
    const record: AppSession = { ...input, id: `session-${this.records.size + 1}`, createdAt: now, lastActivityAt: now, revokedAt: null };
    this.records.set(input.tokenHash, record);
  }

  async withLockedSession<T>(
    tokenHash: string,
    operation: (session: AppSession | null, update: (data: Prisma.AppSessionUpdateInput) => Promise<void>) => Promise<T>,
  ): Promise<T> {
    const previous = this.locks.get(tokenHash) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => { release = resolve; });
    this.locks.set(tokenHash, previous.then(() => next));
    await previous;
    try {
      const session = this.records.get(tokenHash) ?? null;
      return await operation(session, async (data) => {
        if (!session) throw new Error('Missing test session.');
        if (data.lastActivityAt instanceof Date) session.lastActivityAt = data.lastActivityAt;
        if (data.revokedAt instanceof Date) session.revokedAt = data.revokedAt;
        if (data.encryptedProviderTokens === null || data.encryptedProviderTokens instanceof Uint8Array) {
          session.encryptedProviderTokens = data.encryptedProviderTokens;
        }
        if (data.encryptionKeyId === null || typeof data.encryptionKeyId === 'string') {
          session.encryptionKeyId = data.encryptionKeyId;
        }
      });
    } finally {
      release();
    }
  }

  async list(identityUserId: string, now: Date, activeSince: Date): Promise<AppSession[]> {
    return Array.from(this.records.values()).filter((session) =>
      session.identityUserId === identityUserId && !session.revokedAt &&
      session.expiresAt > now && session.lastActivityAt > activeSince,
    );
  }

  async revoke(identityUserId: string, id: string, now: Date): Promise<AppSession | null> {
    const session = Array.from(this.records.values()).find((record) =>
      record.identityUserId === identityUserId && record.id === id && !record.revokedAt,
    );
    if (!session) return null;
    const original = { ...session };
    session.revokedAt = now;
    session.encryptedProviderTokens = null;
    session.encryptionKeyId = null;
    return original;
  }

  async revokeAll(identityUserId: string, now: Date): Promise<void> {
    for (const session of this.records.values()) {
      if (session.identityUserId === identityUserId && !session.revokedAt) {
        session.revokedAt = now;
        session.encryptedProviderTokens = null;
        session.encryptionKeyId = null;
      }
    }
  }
}
