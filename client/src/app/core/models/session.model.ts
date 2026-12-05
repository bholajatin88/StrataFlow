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

export interface DeviceSession {
  id: string;
  deviceLabel: string | null;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  current: boolean;
}
