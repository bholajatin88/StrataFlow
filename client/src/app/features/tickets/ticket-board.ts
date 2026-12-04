import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { httpErrorMessage } from '../../core/http-error-message';
import type { WorkspaceMembership } from '../../core/models/session.model';
import { createTicketForm } from './forms/ticket.forms';
import { ticketPriorities, ticketStatuses } from './models/ticket.model';
import type { Ticket } from './models/ticket.model';
import { TicketService } from './ticket.service';

@Component({
  selector: 'app-ticket-board',
  imports: [ReactiveFormsModule],
  templateUrl: './ticket-board.html',
  styleUrl: './ticket-board.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TicketBoard implements OnInit {
  readonly workspace = input.required<WorkspaceMembership>();
  readonly savingChange = output<boolean>();
  private readonly service = inject(TicketService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('ticketTitle');
  private readonly createButton = viewChild<ElementRef<HTMLButtonElement>>('createButton');
  private readonly detailsHeading = viewChild<ElementRef<HTMLHeadingElement>>('detailsHeading');
  protected readonly form = createTicketForm(inject(NonNullableFormBuilder));
  protected readonly statuses = ticketStatuses;
  protected readonly priorities = ticketPriorities;
  protected readonly tickets = signal<Ticket[]>([]);
  protected readonly page = signal(1);
  protected readonly requestedPage = signal(1);
  protected readonly hasNextPage = signal(false);
  protected readonly loading = signal(false);
  protected readonly listError = signal(false);
  protected readonly busy = signal(false);
  protected readonly formOpen = signal(false);
  protected readonly viewedTicket = signal<Ticket | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected readonly deletingId = signal<string | null>(null);
  protected readonly error = signal('');
  protected readonly notice = signal('');

  ngOnInit(): void {
    this.load(1);
  }

  protected load(page: number): void {
    if (this.loading() || this.busy()) return;
    this.requestedPage.set(page);
    this.loading.set(true);
    this.listError.set(false);
    this.error.set('');
    this.service.list(this.workspace().id, page).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result) => {
        if (result.page !== this.page()) {
          if (this.editingId()) this.closeForm();
          this.deletingId.set(null);
        }
        this.tickets.set(result.tickets);
        this.page.set(result.page);
        this.hasNextPage.set(result.hasNextPage);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(httpErrorMessage(error));
        this.listError.set(true);
        this.loading.set(false);
      },
    });
  }

  protected edit(ticket: Ticket): void {
    this.editingId.set(ticket.id);
    this.deletingId.set(null);
    this.form.setValue({
      title: ticket.title,
      description: ticket.description,
      status: ticket.status,
      priority: ticket.priority,
    });
    this.error.set('');
    this.notice.set('');
    this.openForm();
  }

  protected viewTicket(ticket: Ticket): void {
    this.viewedTicket.set(ticket);
    this.deletingId.set(null);
    this.error.set('');
    this.notice.set('');
    afterNextRender(() => this.detailsHeading()?.nativeElement.focus(), { injector: this.injector });
  }

  protected openForm(): void {
    this.formOpen.set(true);
    afterNextRender(() => this.titleInput()?.nativeElement.focus(), { injector: this.injector });
  }

  protected closeForm(): void {
    this.editingId.set(null);
    this.form.reset();
    this.formOpen.set(false);
  }

  protected backFromForm(): void {
    this.closeForm();
    afterNextRender(() => {
      if (this.viewedTicket()) this.detailsHeading()?.nativeElement.focus();
      else this.createButton()?.nativeElement.focus();
    }, { injector: this.injector });
  }

  protected backToTickets(): void {
    this.viewedTicket.set(null);
    afterNextRender(() => this.createButton()?.nativeElement.focus(), { injector: this.injector });
  }

  protected save(): void {
    if (this.busy() || this.loading()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const editingId = this.editingId();
    const input = this.form.getRawValue();
    this.busy.set(true);
    this.savingChange.emit(true);
    this.error.set('');
    this.notice.set('');
    const request = editingId
      ? this.service.update(this.workspace().id, editingId, input)
      : this.service.create(this.workspace().id, input);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.closeForm();
        this.viewedTicket.set(null);
        this.notice.set(editingId ? 'Ticket updated.' : 'Ticket created.');
        this.busy.set(false);
        this.savingChange.emit(false);
        this.load(editingId ? this.page() : 1);
      },
      error: (error: unknown) => this.requestFailed(error),
    });
  }

  protected remove(ticketId: string): void {
    if (this.busy() || this.loading()) return;
    this.busy.set(true);
    this.savingChange.emit(true);
    this.error.set('');
    this.notice.set('');
    this.service.remove(this.workspace().id, ticketId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.deletingId.set(null);
        if (this.editingId() === ticketId) this.closeForm();
        this.notice.set('Ticket deleted.');
        this.busy.set(false);
        this.savingChange.emit(false);
        this.load(this.tickets().length === 1 && this.page() > 1 ? this.page() - 1 : this.page());
      },
      error: (error: unknown) => this.requestFailed(error),
    });
  }

  private requestFailed(error: unknown): void {
    this.error.set(httpErrorMessage(error));
    this.busy.set(false);
    this.savingChange.emit(false);
  }
}
