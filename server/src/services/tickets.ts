import { HttpError } from '../errors/http-error.ts';
import type { TicketRepository } from '../repositories/tickets.ts';
import type { TicketCreate, TicketUpdate } from '../schemas/tickets.ts';

export function createTicketService(tickets: TicketRepository) {
  return {
    async list(workspaceId: string, page: number, limit: number) {
      const results = await tickets.list(workspaceId, page, limit);
      return { tickets: results.slice(0, limit), hasNextPage: results.length > limit && page < 100_000 };
    },
    create: (workspaceId: string, input: TicketCreate, actorIdentityId: string) => tickets.create(workspaceId, input, actorIdentityId),
    async get(workspaceId: string, ticketId: string) {
      const ticket = await tickets.get(workspaceId, ticketId);
      if (!ticket) throw new HttpError(404, 'Ticket not found.');
      return ticket;
    },
    async update(workspaceId: string, ticketId: string, input: TicketUpdate, actorIdentityId: string) {
      const ticket = await tickets.update(workspaceId, ticketId, input, actorIdentityId);
      if (!ticket) throw new HttpError(404, 'Ticket not found.');
      return ticket;
    },
    async remove(workspaceId: string, ticketId: string, actorIdentityId: string) {
      if (!await tickets.remove(workspaceId, ticketId, actorIdentityId)) throw new HttpError(404, 'Ticket not found.');
    },
  };
}

export type TicketService = ReturnType<typeof createTicketService>;
