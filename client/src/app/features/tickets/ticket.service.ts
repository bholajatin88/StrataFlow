import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import type { Ticket, TicketInput, TicketPage } from './models/ticket.model';

@Injectable({ providedIn: 'root' })
export class TicketService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  list(workspaceId: string, page: number): Observable<TicketPage> {
    return this.auth.withRefresh(() =>
      this.http.get<TicketPage>(this.url(workspaceId), { params: { page } }),
    );
  }

  create(workspaceId: string, input: TicketInput): Observable<{ ticket: Ticket }> {
    return this.auth.withRefresh(() => this.http.post<{ ticket: Ticket }>(this.url(workspaceId), input));
  }

  update(workspaceId: string, ticketId: string, input: TicketInput): Observable<{ ticket: Ticket }> {
    return this.auth.withRefresh(() =>
      this.http.patch<{ ticket: Ticket }>(`${this.url(workspaceId)}/${encodeURIComponent(ticketId)}`, input),
    );
  }

  remove(workspaceId: string, ticketId: string): Observable<void> {
    return this.auth.withRefresh(() =>
      this.http.delete<void>(`${this.url(workspaceId)}/${encodeURIComponent(ticketId)}`),
    );
  }

  private url(workspaceId: string): string {
    return `/api/workspaces/${encodeURIComponent(workspaceId)}/tickets`;
  }
}
