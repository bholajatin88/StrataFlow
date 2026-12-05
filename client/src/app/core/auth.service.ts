import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { catchError, map, of, switchMap, tap, throwError } from 'rxjs';
import type { Observable } from 'rxjs';
import type { DeviceSession, Session } from './models/session.model';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  readonly session = signal<Session | null>(null);

  verificationSettings(): Observable<number> {
    return this.http.get<unknown>('/api/auth/settings').pipe(map((settings) => {
      if (typeof settings !== 'object' || settings === null ||
        !('verificationCodeExpirySeconds' in settings) ||
        typeof settings.verificationCodeExpirySeconds !== 'number' ||
        !Number.isSafeInteger(settings.verificationCodeExpirySeconds) ||
        settings.verificationCodeExpirySeconds <= 0) {
        throw new Error('Invalid verification settings.');
      }
      return settings.verificationCodeExpirySeconds;
    }));
  }

  register(email: string, password: string): Observable<void> {
    return this.http.post('/api/auth/register', { email, password }).pipe(map(() => undefined));
  }

  verifyEmail(email: string, code: string): Observable<void> {
    return this.http.post('/api/auth/verify-email', { email, code }).pipe(map(() => undefined));
  }

  resendVerification(email: string): Observable<void> {
    return this.http.post('/api/auth/resend-verification', { email }).pipe(map(() => undefined));
  }

  requestPasswordReset(email: string): Observable<void> {
    return this.http.post('/api/auth/request-password-reset', { email }).pipe(map(() => undefined));
  }

  resetPassword(tokenHash: string, password: string): Observable<void> {
    return this.http.post('/api/auth/reset-password', { tokenHash, password }).pipe(
      tap(() => this.session.set(null)),
      map(() => undefined),
    );
  }

  login(email: string, password: string): Observable<Session> {
    return this.http.post('/api/auth/login', { email, password }).pipe(
      switchMap(() => this.loadSession()),
      tap((session) => this.session.set(session)),
    );
  }

  restore(): Observable<Session | null> {
    return this.loadSession().pipe(
      catchError((error: unknown) => {
        if (error instanceof HttpErrorResponse && error.status === 401) return of(null);
        return throwError(() => error);
      }),
      tap((session) => this.session.set(session)),
    );
  }

  setupWorkspace(name: string): Observable<Session> {
    return this.withRefresh(() => this.http.post('/api/auth/workspace', { name })).pipe(
      switchMap(() => this.loadSession()),
      tap((session) => this.session.set(session)),
    );
  }

  logout(): Observable<void> {
    return this.http.post('/api/auth/logout', {}).pipe(
      tap(() => this.session.set(null)),
      map(() => undefined),
    );
  }

  listSessions(): Observable<DeviceSession[]> {
    return this.withRefresh(() => this.http.get<{ sessions: DeviceSession[] }>('/api/auth/sessions')).pipe(
      map((response) => response.sessions),
    );
  }

  revokeSession(id: string): Observable<void> {
    return this.withRefresh(() => this.http.delete(`/api/auth/sessions/${encodeURIComponent(id)}`)).pipe(
      map(() => undefined),
    );
  }

  private loadSession(): Observable<Session> {
    return this.withRefresh(() => this.http.get<Session>('/api/auth/me'));
  }

  withRefresh<T>(request: () => Observable<T>): Observable<T> {
    return request().pipe(
      catchError((error: unknown) => {
        if (!(error instanceof HttpErrorResponse) || error.status !== 401) return throwError(() => error);
        return this.http.post('/api/auth/refresh', {}).pipe(switchMap(() => request()));
      }),
    );
  }
}
