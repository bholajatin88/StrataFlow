export interface Identity {
  id: string;
  email: string;
}

export interface IdentitySession {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: Identity;
}

export interface IdentityProvider {
  register(email: string, password: string): Promise<void>;
  resendVerification(email: string): Promise<void>;
  verifyEmail(email: string, code: string): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  resetPassword(tokenHash: string, password: string, onVerified: (identityUserId: string) => Promise<void>): Promise<void>;
  login(email: string, password: string): Promise<IdentitySession>;
  getUser(accessToken: string): Promise<Identity>;
  refresh(refreshToken: string): Promise<IdentitySession>;
  logout(accessToken: string): Promise<void>;
}
