import { HttpErrorResponse } from '@angular/common/http';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { AuthService } from './core/auth.service';
import { httpErrorMessage } from './core/http-error-message';
import { AppView } from './core/models/app-view.model';
import type { DeviceSession, Session } from './core/models/session.model';
import { createCredentialsForm, createVerificationForm } from './features/auth/forms/auth.forms';
import { emailValidators, passwordValidators } from './features/auth/forms/auth.validators';
import { createWorkspaceForm } from './features/workspaces/forms/workspace.forms';
import { TicketBoard } from './features/tickets/ticket-board';

@Component({
  selector: 'app-root',
  imports: [DatePipe, ReactiveFormsModule, TicketBoard],
  styleUrl: './app.css',
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App implements OnInit {
  private readonly forms = inject(NonNullableFormBuilder);
  protected readonly auth = inject(AuthService);
  protected readonly View = AppView;
  private readonly verificationCodeExpirySeconds = signal<number | null>(null);
  private verificationSettingsLoading = false;
  protected readonly verificationSettingsError = signal(false);
  protected readonly verificationCodeExpiry = computed(() => {
    const seconds = this.verificationCodeExpirySeconds();
    if (seconds === null) return null;
    return seconds % 60 === 0
      ? `${seconds / 60} minute${seconds === 60 ? '' : 's'}`
      : `${seconds} second${seconds === 1 ? '' : 's'}`;
  });
  protected readonly view = signal<AppView>(AppView.Loading);
  protected readonly busy = signal(false);
  protected readonly resending = signal(false);
  protected readonly error = signal('');
  protected readonly notice = signal('');
  protected readonly selectedWorkspaceId = signal<string | null>(null);
  protected readonly ticketBusy = signal(false);
  protected readonly deviceSessions = signal<DeviceSession[]>([]);
  protected readonly selectedWorkspaces = computed(() =>
    this.auth.session()?.workspaces.filter((workspace) => workspace.id === this.selectedWorkspaceId()) ?? [],
  );

  protected readonly loginForm = createCredentialsForm(this.forms);
  protected readonly registerForm = createCredentialsForm(this.forms);
  protected readonly verifyForm = createVerificationForm(this.forms);
  protected readonly workspaceForm = createWorkspaceForm(this.forms);
  protected readonly recoveryForm = this.forms.group({ email: ['', emailValidators] });
  protected readonly resetForm = this.forms.group({ password: ['', passwordValidators] });
  private recoveryToken = '';

  ngOnInit(): void {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    if (fragment.has('reset_password')) {
      this.recoveryToken = fragment.get('reset_password') ?? '';
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      this.view.set(AppView.ResetPassword);
      if (!this.recoveryToken) this.error.set('The recovery link is invalid. Request a new link.');
      return;
    }
    this.restore();
  }

  protected restore(): void {
    this.view.set(AppView.Loading);
    this.error.set('');
    this.auth.restore().subscribe({
      next: (session) => this.showSession(session),
      error: (error: unknown) => {
        this.error.set(httpErrorMessage(error));
        this.view.set(AppView.Error);
      },
    });
  }

  protected show(view: AppView.Login | AppView.Register | AppView.Verify | AppView.ForgotPassword): void {
    if (view === AppView.Verify && !this.verifyForm.controls.email.value && this.loginForm.controls.email.valid) {
      this.verifyForm.controls.email.setValue(this.loginForm.controls.email.value);
    }
    if (view === AppView.ForgotPassword && this.view() !== AppView.RecoveryEmailSent && this.loginForm.controls.email.valid) {
      this.recoveryForm.controls.email.setValue(this.loginForm.controls.email.value);
    }
    this.recoveryToken = '';
    this.resetForm.reset();
    this.loginForm.controls.password.reset();
    this.registerForm.controls.password.reset();
    this.error.set('');
    this.notice.set('');
    this.view.set(view);
    if (view === AppView.Verify) this.loadVerificationSettings();
  }

  protected requestPasswordReset(): void {
    if (this.busy() || this.recoveryForm.invalid) {
      this.recoveryForm.markAllAsTouched();
      return;
    }
    this.startRequest();
    this.auth.requestPasswordReset(this.recoveryForm.controls.email.value).subscribe({
      next: () => {
        this.notice.set('If the address is eligible, check your email for a recovery link.');
        this.view.set(AppView.RecoveryEmailSent);
        this.busy.set(false);
      },
      error: (error: unknown) => this.requestFailed(error),
    });
  }

  protected resetPassword(): void {
    if (this.busy() || this.resetForm.invalid || !this.recoveryToken) {
      this.resetForm.markAllAsTouched();
      if (!this.recoveryToken) this.error.set('The recovery link is invalid. Request a new link.');
      return;
    }
    this.startRequest();
    this.auth.resetPassword(this.recoveryToken, this.resetForm.controls.password.value).subscribe({
      next: () => {
        this.recoveryToken = '';
        this.resetForm.reset();
        this.loginForm.controls.password.reset();
        this.notice.set('Password updated. Sign in with your new password.');
        this.view.set(AppView.Login);
        this.busy.set(false);
      },
      error: (error: unknown) => this.requestFailed(error),
    });
  }

  protected loadVerificationSettings(): void {
    if (this.verificationSettingsLoading || this.verificationCodeExpirySeconds() !== null) return;
    this.verificationSettingsLoading = true;
    this.verificationSettingsError.set(false);
    this.auth.verificationSettings().subscribe({
      next: (seconds) => {
        this.verificationSettingsLoading = false;
        this.verificationCodeExpirySeconds.set(seconds);
      },
      error: () => {
        this.verificationSettingsLoading = false;
        this.verificationSettingsError.set(true);
      },
    });
  }

  protected register(): void {
    if (this.busy() || this.registerForm.invalid) {
      this.registerForm.markAllAsTouched();
      return;
    }
    const { email, password } = this.registerForm.getRawValue();
    this.startRequest();
    this.auth.register(email, password).subscribe({
      next: () => {
        this.registerForm.controls.password.reset();
        this.verifyForm.controls.email.setValue(email);
        this.notice.set('If registration is available, check your email for a verification code.');
        this.view.set(AppView.Verify);
        this.loadVerificationSettings();
        this.busy.set(false);
      },
      error: (error: unknown) => this.requestFailed(error),
    });
  }

  protected verify(): void {
    if (this.busy() || this.verifyForm.invalid) {
      this.verifyForm.markAllAsTouched();
      return;
    }
    const { email, code } = this.verifyForm.getRawValue();
    this.startRequest();
    this.auth.verifyEmail(email, code).subscribe({
      next: () => {
        this.verifyForm.controls.code.reset();
        this.loginForm.controls.email.setValue(email);
        this.notice.set('Email verified. Sign in to continue.');
        this.view.set(AppView.Login);
        this.busy.set(false);
      },
      error: (error: unknown) => this.requestFailed(error),
    });
  }

  protected resendVerification(): void {
    if (this.busy()) return;
    const email = this.verifyForm.controls.email;
    if (email.invalid) {
      email.markAsTouched();
      this.error.set('Enter a valid email address to request another code.');
      return;
    }
    this.startRequest();
    this.resending.set(true);
    this.auth.resendVerification(email.value).subscribe({
      next: () => {
        this.verifyForm.controls.code.reset();
        this.notice.set('If the address is eligible, check your email for a verification code.');
        this.resending.set(false);
        this.busy.set(false);
      },
      error: (error: unknown) => {
        this.resending.set(false);
        this.requestFailed(error);
      },
    });
  }

  protected login(): void {
    if (this.busy() || this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }
    const { email, password } = this.loginForm.getRawValue();
    this.startRequest();
    this.auth.login(email, password).subscribe({
      next: (session) => {
        this.loginForm.controls.password.reset();
        this.showSession(session);
        this.busy.set(false);
      },
      error: (error: unknown) => {
        const body: unknown = error instanceof HttpErrorResponse ? error.error : undefined;
        if (error instanceof HttpErrorResponse && error.status === 403 &&
          typeof body === 'object' && body !== null && 'code' in body && body.code === 'EMAIL_NOT_VERIFIED') {
          this.verifyForm.controls.email.setValue(email);
          this.verifyForm.controls.code.reset();
          this.show(AppView.Verify);
          this.notice.set('Verify your email to sign in. Enter your code or request a new one.');
          this.busy.set(false);
          return;
        }
        this.requestFailed(error);
      },
    });
  }

  protected setupWorkspace(): void {
    if (this.busy() || this.workspaceForm.invalid) {
      this.workspaceForm.markAllAsTouched();
      return;
    }
    this.startRequest();
    this.auth.setupWorkspace(this.workspaceForm.controls.name.value).subscribe({
      next: (session) => {
        this.workspaceForm.reset();
        this.showSession(session);
        this.busy.set(false);
      },
      error: (error: unknown) => this.requestFailed(error),
    });
  }

  protected logout(): void {
    if (this.busy() || this.ticketBusy()) return;
    this.startRequest();
    this.auth.logout().subscribe({
      next: () => {
        this.selectedWorkspaceId.set(null);
        this.notice.set('Signed out.');
        this.busy.set(false);
        this.restore();
      },
      error: (error: unknown) => this.requestFailed(error),
    });
  }

  protected showSessions(): void {
    if (this.busy() || this.ticketBusy()) return;
    this.view.set(AppView.Sessions);
    this.deviceSessions.set([]);
    this.startRequest();
    this.auth.listSessions().subscribe({
      next: (sessions) => {
        this.deviceSessions.set(sessions);
        this.busy.set(false);
      },
      error: (error: unknown) => this.requestFailed(error),
    });
  }

  protected revokeSession(session: DeviceSession): void {
    if (this.busy() || session.current) return;
    this.startRequest();
    this.auth.revokeSession(session.id).subscribe({
      next: () => {
        this.deviceSessions.update((sessions) => sessions.filter((item) => item.id !== session.id));
        this.notice.set('Session ended.');
        this.busy.set(false);
      },
      error: (error: unknown) => {
        this.error.set(httpErrorMessage(error));
        this.auth.listSessions().subscribe({
          next: (sessions) => {
            this.deviceSessions.set(sessions);
            this.busy.set(false);
          },
          error: (listError: unknown) => {
            this.error.set(`${httpErrorMessage(error)} Could not refresh sessions: ${httpErrorMessage(listError)}`);
            this.busy.set(false);
          },
        });
      },
    });
  }

  protected backFromSessions(): void {
    if (this.busy()) return;
    this.error.set('');
    this.notice.set('');
    this.showSession(this.auth.session());
  }

  private showSession(session: Session | null): void {
    this.selectedWorkspaceId.set(null);
    if (!session) {
      this.view.set(AppView.Welcome);
    } else {
      this.view.set(session.needsWorkspace ? AppView.Workspace : AppView.Home);
    }
  }

  private startRequest(): void {
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
  }

  private requestFailed(error: unknown): void {
    this.error.set(httpErrorMessage(error));
    this.busy.set(false);
  }
}
