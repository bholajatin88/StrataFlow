import { createClient } from '@supabase/supabase-js';
import type { Session, User } from '@supabase/supabase-js';
import { z } from 'zod';
import { HttpError } from '../errors/http-error.ts';
import type { Identity, IdentityProvider, IdentitySession } from './identity.ts';

function client() {
  const config = z.object({
    SUPABASE_URL: z.url().refine((value) => URL.canParse(value) && new URL(value).protocol === 'https:'),
    SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  }).safeParse(process.env);
  if (!config.success) {
    throw new HttpError(503, 'Supabase authentication is not configured.');
  }
  return createClient(config.data.SUPABASE_URL, config.data.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

function confirmedUser(user: User): Identity {
  if (!user.email || !user.email_confirmed_at) {
    throw new HttpError(403, 'Email verification is required.');
  }
  return { id: user.id, email: user.email.toLowerCase() };
}

function identitySession(session: Session): IdentitySession {
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresIn: session.expires_in,
    user: confirmedUser(session.user),
  };
}

function providerFailure(operation: string, status?: number): never {
  console.error(`Supabase ${operation} failed with status ${status ?? 'unknown'}.`);
  throw new HttpError(502, 'Authentication provider request failed.');
}

export const supabaseIdentity: IdentityProvider = {
  async register(email, password) {
    const auth = client().auth;
    const { data, error } = await auth.signUp({ email, password });
    if (error) {
      if (error.status === 429) throw new HttpError(429, 'Too many registration attempts.');
      providerFailure('registration', error.status);
    }
    if (data.session) {
      const { error: logoutError } = await auth.admin.signOut(data.session.access_token, 'local');
      if (logoutError) providerFailure('session revocation', logoutError.status);
      throw new HttpError(503, 'Supabase email verification must be enabled.');
    }
  },

  async verifyEmail(email, code) {
    const auth = client().auth;
    const { data, error } = await auth.verifyOtp({ email, token: code, type: 'signup' });
    if (error) {
      if (error.status === 429) throw new HttpError(429, 'Too many verification attempts.');
      if (error.status === 400 || error.status === 403 || error.status === 422) {
        throw new HttpError(400, 'Verification code is invalid or expired.');
      }
      providerFailure('email verification', error.status);
    }
    if (!data.user) providerFailure('email verification');
    confirmedUser(data.user);
    if (data.session) {
      const { error: logoutError } = await auth.admin.signOut(data.session.access_token, 'local');
      if (logoutError) providerFailure('verification session revocation', logoutError.status);
    }
  },

  async login(email, password) {
    const { data, error } = await client().auth.signInWithPassword({ email, password });
    if (error) {
      if (error.code === 'invalid_credentials' || error.code === 'email_not_confirmed') {
        throw new HttpError(401, 'Invalid credentials or email not verified.');
      }
      if (error.status === 429) throw new HttpError(429, 'Too many login attempts.');
      providerFailure('login', error.status);
    }
    if (!data.session) providerFailure('login');
    return identitySession(data.session);
  },

  async getUser(accessToken) {
    const { data, error } = await client().auth.getUser(accessToken);
    if (error) {
      if (error.status === 400 || error.status === 401 || error.status === 403) {
        throw new HttpError(401, 'Session is invalid or expired.');
      }
      providerFailure('session verification', error.status);
    }
    if (!data.user) throw new HttpError(401, 'Session is invalid or expired.');
    return confirmedUser(data.user);
  },

  async refresh(refreshToken) {
    const { data, error } = await client().auth.refreshSession({ refresh_token: refreshToken });
    if (error) {
      if (error.status === 400 || error.status === 401 || error.status === 403) {
        throw new HttpError(401, 'Session is invalid or expired.');
      }
      providerFailure('session refresh', error.status);
    }
    if (!data.session) throw new HttpError(401, 'Session is invalid or expired.');
    return identitySession(data.session);
  },

  async logout(accessToken) {
    const { error } = await client().auth.admin.signOut(accessToken, 'local');
    if (error) providerFailure('logout', error.status);
  },
};
