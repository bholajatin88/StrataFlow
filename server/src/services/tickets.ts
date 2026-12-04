import { HttpError } from '../errors/http-error.ts';
import type { TicketRepository } from '../repositories/tickets.ts';
import type { TicketCreate, TicketUpdate } from '../schemas/tickets.ts';

export function createTicketService(tickets: TicketRepository) {
  return {
    list: (workspaceId: string, page: number, limit: number) => tickets.list(workspaceId, page, limit),
    create: (workspaceId: string, input: TicketCreate) => tickets.create(workspaceId, input),
    async get(workspaceId: string, ticketId: string) {
      const ticket = await tickets.get(workspaceId, ticketId);
      if (!ticket) throw new HttpError(404, 'Ticket not found.');
      return ticket;
    },
    async update(workspaceId: string, ticketId: string, input: TicketUpdate) {
      const ticket = await tickets.update(workspaceId, ticketId, input);
      if (!ticket) throw new HttpError(404, 'Ticket not found.');
      return ticket;
    },
    async remove(workspaceId: string, ticketId: string) {
      if (!await tickets.remove(workspaceId, ticketId)) throw new HttpError(404, 'Ticket not found.');
    },
  };
}

export type TicketService = ReturnType<typeof createTicketService>;
