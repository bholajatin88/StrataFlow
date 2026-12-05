import type { Request, Response, NextFunction } from 'express';
import { HttpError } from '../errors/http-error.ts';
import { identifierSchema } from '../schemas/tickets.ts';
import type { AuthService } from '../services/auth.ts';
import type { WorkspaceMembership } from '../repositories/workspaces.ts';
import { readCookie, sessionCookie } from './cookies.ts';

export interface WorkspaceLocals {
  workspaceId: string;
  workspaceRole: WorkspaceMembership['role'];
  actorIdentityId: string;
}

export function requireWorkspace(auth: AuthService) {
  return async (req: Request, res: Response<unknown, WorkspaceLocals>, next: NextFunction): Promise<void> => {
    const workspaceId = identifierSchema.safeParse(req.params['workspaceId']);
    if (!workspaceId.success) throw new HttpError(400, 'Invalid workspace ID.');
    const token = readCookie(req, sessionCookie);
    if (!token) throw new HttpError(401, 'Sign in is required.');
    const { user, workspaces } = await auth.currentUser(token);
    const membership = workspaces.find((workspace) => workspace.id === workspaceId.data);
    if (!membership) {
      throw new HttpError(404, 'Workspace not found.');
    }
    res.locals.workspaceId = workspaceId.data;
    res.locals.workspaceRole = membership.role;
    res.locals.actorIdentityId = user.id;
    next();
  };
}
