import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { App } from './app';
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
        provideHttpClient(withInterceptors([credentialsInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(App);
  });

  afterEach(() => http.verify());

  it('registers and verifies an email before sign-in', () => {
    signedOut();
    expect(element('h2').textContent).toContain('Welcome');
    element<HTMLButtonElement>('.actions button:last-child').click();
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Create an account');
    enter('#register-email', user.email);
    enter('#register-password', 'password123');
    submit();
    const registration = http.expectOne('/api/auth/register');
    expect(registration.request.withCredentials).toBe(true);
    expect(registration.request.body).toEqual({ email: user.email, password: 'password123' });
    registration.flush({}, { status: 202, statusText: 'Accepted' });
    fixture.detectChanges();

    expect(element<HTMLInputElement>('#verify-email').value).toBe(user.email);
    enter('#verify-code', '123456');
    submit();
    const verification = http.expectOne('/api/auth/verify-email');
    expect(verification.request.body).toEqual({ email: user.email, code: '123456' });
    verification.flush({});
    fixture.detectChanges();
    expect(element<HTMLInputElement>('#login-email').value).toBe(user.email);
    expect(element('[role="status"]').textContent).toContain('Email verified');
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

  it('shows welcome when session restoration fails', () => {
    fixture.detectChanges();
    http.expectOne('/api/auth/me').error(new ProgressEvent('error'));
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Welcome to StrataFlow');
    element<HTMLButtonElement>('.actions button:first-child').click();
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Sign in');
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
    fixture.detectChanges();
    http.expectOne('/api/auth/me').error(new ProgressEvent('error'));
    fixture.detectChanges();
    expect(element('h2').textContent).toContain('Welcome');
    element<HTMLButtonElement>('.actions button:first-child').click();
    fixture.detectChanges();
    enter('#login-email', user.email);
    enter('#login-password', 'password123');
    submit();
    http.expectOne('/api/auth/login').flush(
      { error: 'Invalid credentials.' },
      { status: 401, statusText: 'Unauthorized' },
    );
    fixture.detectChanges();
    expect(element('[role="alert"]').textContent).toContain('Invalid credentials.');
    expect(element('h2').textContent).toContain('Sign in');
  });
});
