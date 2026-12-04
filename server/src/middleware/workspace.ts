import type { Request, Response, NextFunction } from 'express';
import { HttpError } from '../errors/http-error.ts';
import { identifierSchema } from '../schemas/tickets.ts';
import type { AuthService } from '../services/auth.ts';
import { accessCookie, readCookie } from './cookies.ts';

export interface WorkspaceLocals {
  workspaceId: string;
}

export function requireWorkspace(auth: AuthService) {
  return async (req: Request, res: Response<unknown, WorkspaceLocals>, next: NextFunction): Promise<void> => {
    const workspaceId = identifierSchema.safeParse(req.params['workspaceId']);
    if (!workspaceId.success) throw new HttpError(400, 'Invalid workspace ID.');
    const accessToken = readCookie(req, accessCookie);
    if (!accessToken) throw new HttpError(401, 'Sign in is required.');
    const { workspaces } = await auth.currentUser(accessToken);
    if (!workspaces.some((workspace) => workspace.id === workspaceId.data)) {
      throw new HttpError(404, 'Workspace not found.');
    }
    res.locals.workspaceId = workspaceId.data;
    next();
  };
}
