import { database } from '../config/database.ts';
import type { Identity } from '../services/identity.ts';

export interface WorkspaceMembership {
  id: string;
  name: string;
  role: 'ADMIN' | 'MEMBER';
}

export interface WorkspaceRepository {
  list(userId: string): Promise<WorkspaceMembership[]>;
  createFirst(user: Identity, name: string): Promise<WorkspaceMembership>;
}

export const workspaceRepository: WorkspaceRepository = {
  async list(userId) {
    const memberships = await database().workspaceMember.findMany({
      where: { userId },
      include: { workspace: true },
      orderBy: { joinedAt: 'asc' },
    });
    return memberships.map((member) => ({
      id: member.workspace.id,
      name: member.workspace.name,
      role: member.role,
    }));
  },

  async createFirst(user, name) {
    return database().$transaction(async (tx) => {
      const workspace = await tx.workspace.create({
        data: {
          name,
          members: {
            create: {
              role: 'ADMIN',
              user: { create: { id: user.id, email: user.email } },
            },
          },
        },
      });
      await tx.auditEvent.create({
        data: {
          action: 'workspace.create', outcome: 'SUCCESS', actorIdentityId: user.id,
          workspaceId: workspace.id, targetType: 'workspace', targetId: workspace.id,
        },
      });
      return { id: workspace.id, name: workspace.name, role: 'ADMIN' };
    });
  },
};
