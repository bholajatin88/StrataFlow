import { Prisma } from '@prisma/client';
import { HttpError } from '../errors/http-error.ts';
import type { WorkspaceRepository } from '../repositories/workspaces.ts';
import type { Identity, IdentityProvider } from './identity.ts';
import { sessionRepository } from '../repositories/sessions.ts';
import { createSessionService } from './sessions.ts';
import type { SessionService } from './sessions.ts';

export function createAuthService(
  identity: IdentityProvider,
  workspaces: WorkspaceRepository,
  sessions: SessionService = createSessionService(identity, sessionRepository),
) {
  return {
    identity,
    sessions,
    async currentUser(token: string) {
      const { user } = await sessions.authenticate(token);
      const memberships = await workspaces.list(user.id);
      return { user, workspaces: memberships, needsWorkspace: memberships.length === 0 };
    },
    async createFirstWorkspace(user: Identity, name: string) {
      try {
        return await workspaces.createFirst(user, name);
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new HttpError(409, 'Workspace setup has already been completed or the email is already in use.');
        }
        throw error;
      }
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
