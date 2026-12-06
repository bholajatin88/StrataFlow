import { HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { App } from './app';
import { apiTimeoutInterceptor } from './core/api-timeout.interceptor';
import { AuthService } from './core/auth.service';
import { credentialsInterceptor } from './core/credentials.interceptor';

describe('App authentication', () => {
  let fixture: ComponentFixture<App>;
  let http: HttpTestingController;

  const user = { id: 'user-1', email: 'user@example.com' };
  const withoutWorkspace = { user, workspaces: [], needsWorkspace: true };
  const withWorkspace = {
    user,
    workspaces: [{ id: 'workspace-1', name: 'Team', role: 'ADMIN' as const }],
    needsWorkspace: false,
  };

  function element<T extends Element>(selector: string): T {
    const result = fixture.nativeElement.querySelector(selector) as T | null;
    if (!result) throw new Error(`Missing element: ${selector}`);
    return result;
  }

  function enter(selector: string, value: string): void {
    const input = element<HTMLInputElement>(selector);
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  function submit(): void {
    element<HTMLFormElement>('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  }

  function signedOut(): void {
    fixture.detectChanges();
    const request = http.expectOne('/api/auth/me');
    expect(request.request.withCredentials).toBe(true);
    request.flush({ error: 'Sign in is required.' }, { status: 401, statusText: 'Unauthorized' });
    http.expectOne('/api/auth/refresh').flush({}, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideHttpClient(withInterceptors([credentialsInterceptor, apiTimeoutInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(App);
  });

  afterEach(() => http.verify());

  it.each(['login', 'register', 'reset'] as const)(
    'shows %s password validation only after submission',
    (form) => {
      if (form === 'reset') {
        window.history.replaceState(null, '', '/#reset_password=valid-hash');
        fixture.detectChanges();
      } else {
        signedOut();
        element<HTMLButtonElement>(form === 'login' ? '.actions button:first-child' : '.actions button:last-child').click();
        fixture.detectChanges();
        enter(`#${form}-email`, user.email);
        element<HTMLInputElement>(`#${form}-email`).dispatchEvent(new Event('blur'));
      }

      try {
        const password = `#${form}-password`;
        enter(password, 'short');
        element<HTMLInputElement>(password).dispatchEvent(new Event('blur'));
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.validation')).toBeNull();
        submit();
        fixture.detectChanges();
        expect(element('.validation').textContent).toContain('8 to 128 characters');
        enter(password, 'valid-password');
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.validation')).toBeNull();
      } finally {
        if (form === 'reset') window.history.replaceState(null, '', '/');
      }
    },
  );

  it('registers and verifies an email before sign-in', () => {
    signedOut();
    expect(element('h2').textContent).toContain('Welcome');
    element<HTMLButtonElement>('.actions button:nth-child(2)').click();
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Create an account');
    enter('#register-email', user.email);
    enter('#register-password', 'password123');
    submit();
    const registration = http.expectOne('/api/auth/register');
    expect(registration.request.withCredentials).toBe(true);
    expect(registration.request.headers.get('X-StrataFlow-Request')).toBe('1');
    expect(registration.request.body).toEqual({ email: user.email, password: 'password123' });
    registration.flush({}, { status: 202, statusText: 'Accepted' });
    http.expectOne('/api/auth/settings').flush({ verificationCodeExpirySeconds: 600 });
    fixture.detectChanges();

    expect(element<HTMLInputElement>('#verify-email').value).toBe(user.email);
    enter('#verify-code', '00123456');
    submit();
    const verification = http.expectOne('/api/auth/verify-email');
    expect(verification.request.body).toEqual({ email: user.email, code: '00123456' });
    verification.flush({});
    fixture.detectChanges();
    expect(element<HTMLInputElement>('#login-email').value).toBe(user.email);
    expect(element('[role="status"]').textContent).toContain('Email verified');
  });

  it('lets a returning user resend a verification code using only their email', () => {
    signedOut();
    element<HTMLButtonElement>('.actions button:first-child').click();
    fixture.detectChanges();
    element<HTMLButtonElement>('.actions button:nth-child(2)').click();
    http.expectOne('/api/auth/settings').flush({ verificationCodeExpirySeconds: 600 });
    fixture.detectChanges();
    expect(element('section').textContent).toContain('expire 10 minutes');
    const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'));
    const resend = buttons.find((button) => button.textContent?.trim() === 'Resend verification code');
    if (!resend) throw new Error('Missing resend button');
    resend.click();
    fixture.detectChanges();
    expect(element('[role="alert"]').textContent).toContain('valid email');
    http.expectNone('/api/auth/resend-verification');

    enter('#verify-email', user.email);
    resend.click();
    const request = http.expectOne('/api/auth/resend-verification');
    expect(request.request.body).toEqual({ email: user.email });
    fixture.detectChanges();
    expect(resend.disabled).toBe(true);
    expect(resend.textContent).toContain('Sending code');
    request.flush({}, { status: 202, statusText: 'Accepted' });
    fixture.detectChanges();
    expect(element('[role="status"]').textContent).toContain('If the address is eligible');

    resend.click();
    http.expectOne('/api/auth/resend-verification').flush(
      { error: 'Too many verification requests. Please try again later.' },
      { status: 429, statusText: 'Too Many Requests' },
    );
    fixture.detectChanges();
    expect(element('[role="alert"]').textContent).toContain('Too many verification requests');
  });

  it('moves an unverified login to verification and sends a resend request', () => {
    signedOut();
    element<HTMLButtonElement>('.actions button:first-child').click();
    fixture.detectChanges();
    enter('#login-email', user.email);
    enter('#login-password', 'password123');
    submit();
    http.expectOne('/api/auth/login').flush(
      { error: 'Email verification is required.', code: 'EMAIL_NOT_VERIFIED' },
      { status: 403, statusText: 'Forbidden' },
    );
    http.expectOne('/api/auth/settings').flush({ verificationCodeExpirySeconds: 120 });
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Verify your email');
    expect(element('section').textContent).toContain('expire 2 minutes');
    expect(element<HTMLInputElement>('#verify-email').value).toBe(user.email);
    expect(element('[role="status"]').textContent).toContain('Verify your email');
    http.expectNone('/api/auth/resend-verification');
    const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'));
    const resend = buttons.find((button) => button.textContent?.trim() === 'Resend verification code');
    if (!resend) throw new Error('Missing resend button');
    resend.click();
    const request = http.expectOne('/api/auth/resend-verification');
    expect(request.request.body).toEqual({ email: user.email });
    request.flush({}, { status: 202, statusText: 'Accepted' });
    fixture.detectChanges();
    enter('#verify-code', '00123456');
    submit();
    const verification = http.expectOne('/api/auth/verify-email');
    expect(verification.request.body).toEqual({ email: user.email, code: '00123456' });
    verification.flush({});
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Sign in');
    expect(element<HTMLInputElement>('#login-password').value).toBe('');
  });

  it('accepts a 10-digit code and rejects invalid code lengths or characters', () => {
    signedOut();
    element<HTMLButtonElement>('.actions button:first-child').click();
    fixture.detectChanges();
    element<HTMLButtonElement>('.actions button:nth-child(2)').click();
    http.expectOne('/api/auth/settings').flush({ verificationCodeExpirySeconds: 600 });
    fixture.detectChanges();
    enter('#verify-email', user.email);
    expect(element<HTMLInputElement>('#verify-code').maxLength).toBe(10);
    for (const code of ['12345', '12345678901', '12345a']) {
      enter('#verify-code', code);
      submit();
      http.expectNone('/api/auth/verify-email');
    }
    enter('#verify-code', '0012345678');
    submit();
    const request = http.expectOne('/api/auth/verify-email');
    expect(request.request.body).toEqual({ email: user.email, code: '0012345678' });
    request.flush({});
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Sign in');
  });

  it('shows an expiry loading error and allows retrying without blocking verification', () => {
    signedOut();
    element<HTMLButtonElement>('.actions button:first-child').click();
    fixture.detectChanges();
    element<HTMLButtonElement>('.actions button:nth-child(2)').click();
    http.expectOne('/api/auth/settings').flush({}, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    expect(element('[role="alert"]').textContent).toContain('Could not load');
    expect(element<HTMLInputElement>('#verify-code')).toBeTruthy();
    const retry = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'))
      .find((button) => button.textContent?.trim() === 'Retry loading expiry');
    if (!retry) throw new Error('Missing retry button');
    retry.click();
    http.expectOne('/api/auth/settings').flush({ verificationCodeExpirySeconds: 90 });
    fixture.detectChanges();
    expect(element('section').textContent).toContain('expire 90 seconds');
  });

  it('requests a recovery link without disclosing whether the email exists', () => {
    signedOut();
    element<HTMLButtonElement>('.actions button:first-child').click();
    fixture.detectChanges();
    enter('#login-email', 'different@example.com');
    element<HTMLButtonElement>('.actions button:last-child').click();
    fixture.detectChanges();
    enter('#recovery-email', user.email);
    submit();
    const request = http.expectOne('/api/auth/request-password-reset');
    expect(request.request.body).toEqual({ email: user.email });
    expect(request.request.headers.get('X-StrataFlow-Request')).toBe('1');
    request.flush({}, { status: 202, statusText: 'Accepted' });
    fixture.detectChanges();
    expect(element('[role="status"]').textContent).toContain('If the address is eligible');
    expect(element('h2').textContent).toContain('Check your email');
    expect(fixture.nativeElement.querySelector('#recovery-email')).toBeNull();
    element<HTMLButtonElement>('.actions button:first-child').click();
    fixture.detectChanges();
    expect(element<HTMLInputElement>('#recovery-email').value).toBe(user.email);
    submit();
    http.expectOne('/api/auth/request-password-reset').flush({}, { status: 202, statusText: 'Accepted' });
    fixture.detectChanges();
    element<HTMLButtonElement>('.actions button:last-child').click();
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Sign in');
  });

  it('keeps the recovery form visible when sending the request fails', () => {
    signedOut();
    element<HTMLButtonElement>('.actions button:first-child').click();
    fixture.detectChanges();
    element<HTMLButtonElement>('.actions button:last-child').click();
    fixture.detectChanges();
    enter('#recovery-email', user.email);
    submit();
    http.expectOne('/api/auth/request-password-reset').flush(
      { error: 'Too many recovery requests.' },
      { status: 429, statusText: 'Too Many Requests' },
    );
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Recover your password');
    expect(element('[role="alert"]').textContent).toContain('Too many recovery requests');
    expect(element<HTMLInputElement>('#recovery-email').value).toBe(user.email);
  });

  it('removes the recovery token from the URL and sends it only when the new password is submitted', () => {
    window.history.replaceState(null, '', '/#reset_password=valid-hash');
    try {
      fixture.detectChanges();
      expect(window.location.hash).toBe('');
      http.expectNone('/api/auth/me');
      http.expectNone('/api/auth/reset-password');
      enter('#reset-password', 'new-password');
      submit();
      const request = http.expectOne('/api/auth/reset-password');
      expect(request.request.body).toEqual({ tokenHash: 'valid-hash', password: 'new-password' });
      request.flush({});
      fixture.detectChanges();
      expect(element('[role="status"]').textContent).toContain('Password updated');
      expect(element('h2').textContent).toContain('Sign in');
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('shows session on successful restoration', () => {
    fixture.detectChanges();
    http.expectOne('/api/auth/me').flush(withWorkspace);
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Your workspaces');
    expect(element('li').textContent).toContain('Team');
  });

  it('shows session on successful restoration', () => {
    fixture.detectChanges();
    http.expectOne('/api/auth/me').flush(withWorkspace);
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Your workspaces');
    expect(element('li').textContent).toContain('Team');
  });

  it('reports a session restoration failure and allows retrying', () => {
    fixture.detectChanges();
    http.expectOne('/api/auth/me').error(new ProgressEvent('error'));
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Could not check your session');
    element<HTMLButtonElement>('button').click();
    http.expectOne('/api/auth/me').flush({}, { status: 401, statusText: 'Unauthorized' });
    http.expectOne('/api/auth/refresh').flush({}, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Welcome to StrataFlow');
  });

  it('shows a session timeout and allows retrying', () => {
    vi.spyOn(TestBed.inject(AuthService), 'restore')
      .mockReturnValueOnce(throwError(() => new HttpErrorResponse({
        status: 0,
        error: new DOMException('Request timed out', 'TimeoutError'),
      })))
      .mockReturnValueOnce(of(null));
    fixture.detectChanges();
    expect(element('[role="alert"]').textContent).toContain('timed out');
    expect(element('h2').textContent).toContain('Could not check your session');
    element<HTMLButtonElement>('button').click();
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Welcome');
  });

  it('signs in, creates a workspace, and signs out', () => {
    signedOut();
    expect(element('h2').textContent).toContain('Welcome');
    element<HTMLButtonElement>('.actions button:first-child').click();
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Sign in');
    enter('#login-email', user.email);
    enter('#login-password', 'password123');
    submit();
    http.expectOne('/api/auth/login').flush({});
    http.expectOne('/api/auth/me').flush(withoutWorkspace);
    fixture.detectChanges();
    enter('#workspace-name', 'Team');
    submit();
    const setup = http.expectOne('/api/auth/workspace');
    expect(setup.request.body).toEqual({ name: 'Team' });
    setup.flush({}, { status: 201, statusText: 'Created' });
    http.expectOne('/api/auth/me').flush(withWorkspace);
    fixture.detectChanges();
    expect(element('li').textContent).toContain('Team');
    element<HTMLButtonElement>('.sign-out').click();
    http.expectOne('/api/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
    http.expectOne('/api/auth/me').flush({}, { status: 401, statusText: 'Unauthorized' });
    http.expectOne('/api/auth/refresh').flush({}, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Welcome');
    const signIn = element<HTMLButtonElement>('.actions button:first-child');
    expect(signIn.disabled).toBe(false);
    signIn.click();
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Sign in');
  });

  it('shows session and sign-in errors without treating them as successful authentication', () => {
    signedOut();
    expect(element('h2').textContent).toContain('Welcome');
    element<HTMLButtonElement>('.actions button:first-child').click();
    fixture.detectChanges();
    enter('#login-email', user.email);
    enter('#login-password', 'password123');
    submit();
    http.expectOne('/api/auth/login').flush(
      { error: 'Invalid email or password.' },
      { status: 401, statusText: 'Unauthorized' },
    );
    fixture.detectChanges();
    expect(element('[role="alert"]').textContent).toContain('Invalid email or password.');
    expect(element('h2').textContent).toContain('Sign in');
  });

  it('lists devices and ends another session without ending the current one', () => {
    fixture.detectChanges();
    http.expectOne('/api/auth/me').flush(withWorkspace);
    fixture.detectChanges();
    const manage = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'))
      .find((button) => button.textContent?.trim() === 'Manage sessions');
    if (!manage) throw new Error('Missing manage sessions button');
    manage.click();
    http.expectOne('/api/auth/sessions').flush({
      sessions: [
        { id: 'current', current: true, deviceLabel: 'Current browser', lastActivityAt: '2026-01-01T12:00:00Z' },
        { id: 'other', current: false, deviceLabel: 'Other browser', lastActivityAt: '2026-01-01T11:00:00Z' },
      ],
    });
    fixture.detectChanges();
    expect(element('section').textContent).toContain('Current session');
    const end = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'))
      .find((button) => button.textContent?.trim() === 'End session');
    if (!end) throw new Error('Missing end session button');
    end.click();
    const request = http.expectOne('/api/auth/sessions/other');
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();
    expect(element('section').textContent).not.toContain('Other browser');
    expect(element('[role="status"]').textContent).toContain('Session ended');
    element<HTMLButtonElement>('.text-button').click();
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Your workspaces');
  });
});
