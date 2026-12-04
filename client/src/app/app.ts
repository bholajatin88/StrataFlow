import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { AuthService } from './core/auth.service';
import { AppView } from './core/models/app-view.model';
import type { Session } from './core/models/session.model';
import { createCredentialsForm, createVerificationForm } from './features/auth/forms/auth.forms';
import { createWorkspaceForm } from './features/workspaces/forms/workspace.forms';

@Component({
  selector: 'app-root',
  imports: [ReactiveFormsModule],
  styleUrl: './app.css',
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App implements OnInit {
  private readonly forms = inject(NonNullableFormBuilder);
  protected readonly auth = inject(AuthService);
  protected readonly View = AppView;
  protected readonly view = signal<AppView>(AppView.Loading);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly notice = signal('');

  protected readonly loginForm = createCredentialsForm(this.forms);
  protected readonly registerForm = createCredentialsForm(this.forms);
  protected readonly verifyForm = createVerificationForm(this.forms);
  protected readonly workspaceForm = createWorkspaceForm(this.forms);

  ngOnInit(): void {
    this.restore();
  }

  protected restore(): void {
    this.view.set(AppView.Loading);
    this.error.set('');
    this.auth.restore().subscribe({
      next: (session) => this.showSession(session),
      error: (error: unknown) => {
        this.error.set(this.errorMessage(error));
        this.view.set(AppView.Error);
      },
    });
  }

  protected show(view: AppView.Login | AppView.Register | AppView.Verify): void {
    this.loginForm.controls.password.reset();
    this.registerForm.controls.password.reset();
    this.error.set('');
    this.notice.set('');
    this.view.set(view);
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
        this.notice.set('If registration is available, check your email for a six-digit code.');
        this.view.set(AppView.Verify);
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
      error: (error: unknown) => this.requestFailed(error),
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
    if (this.busy()) return;
    this.startRequest();
    this.auth.logout().subscribe({
      next: () => {
        this.show(AppView.Login);
        this.notice.set('Signed out.');
        this.busy.set(false);
      },
      error: (error: unknown) => this.requestFailed(error),
    });
  }

  private showSession(session: Session | null): void {
    this.view.set(!session ? AppView.Login : session.needsWorkspace ? AppView.Workspace : AppView.Home);
  }

  private startRequest(): void {
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
  }

  private requestFailed(error: unknown): void {
    this.error.set(this.errorMessage(error));
    this.busy.set(false);
  }

  private errorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 0) return 'Cannot reach the server. Check that the local API is running.';
      const body: unknown = error.error;
      if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') {
        return body.error;
      }
    }
    return 'Something went wrong. Please try again.';
  }
}
