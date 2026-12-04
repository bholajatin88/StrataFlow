import { Prisma } from '@prisma/client';
import { HttpError } from '../errors/http-error.ts';
import type { WorkspaceRepository } from '../repositories/workspaces.ts';
import type { Identity, IdentityProvider } from './identity.ts';

export function createAuthService(identity: IdentityProvider, workspaces: WorkspaceRepository) {
  return {
    identity,
    async currentUser(accessToken: string) {
      const user = await identity.getUser(accessToken);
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
