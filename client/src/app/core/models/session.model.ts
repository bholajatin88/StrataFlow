export interface SessionUser {
  id: string;
  email: string;
}

export interface WorkspaceMembership {
  id: string;
  name: string;
  role: 'ADMIN' | 'MEMBER';
}

export interface Session {
  user: SessionUser;
  workspaces: WorkspaceMembership[];
  needsWorkspace: boolean;
}
