import type { Request, Response } from 'express';
import { HttpError } from '../errors/http-error.ts';
import { requireJson } from '../middleware/json.ts';
import type { WorkspaceLocals } from '../middleware/workspace.ts';
import { identifierSchema, paginationSchema, ticketCreateSchema, ticketUpdateSchema } from '../schemas/tickets.ts';
import type { TicketService } from '../services/tickets.ts';

type WorkspaceResponse = Response<unknown, WorkspaceLocals>;

function ticketId(req: Request): string {
  const parsed = identifierSchema.safeParse(req.params['ticketId']);
  if (!parsed.success) throw new HttpError(400, 'Invalid ticket ID.');
  return parsed.data;
}

export function createTicketController(tickets: TicketService) {
  return {
    async list(req: Request, res: WorkspaceResponse): Promise<void> {
      const pagination = paginationSchema.safeParse(req.query);
      if (!pagination.success) throw new HttpError(400, 'Invalid pagination parameters.');
      const { page, limit } = pagination.data;
      res.json({ ...await tickets.list(res.locals.workspaceId, page, limit), page, limit });
    },
    async get(req: Request, res: WorkspaceResponse): Promise<void> {
      res.json({ ticket: await tickets.get(res.locals.workspaceId, ticketId(req)) });
    },
    async create(req: Request, res: WorkspaceResponse): Promise<void> {
      requireJson(req);
      const input = ticketCreateSchema.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Invalid ticket data.');
      res.status(201).json({ ticket: await tickets.create(res.locals.workspaceId, input.data, res.locals.actorIdentityId) });
    },
    async update(req: Request, res: WorkspaceResponse): Promise<void> {
      requireJson(req);
      const input = ticketUpdateSchema.safeParse(req.body);
      if (!input.success) throw new HttpError(400, 'Invalid ticket data.');
      res.json({ ticket: await tickets.update(res.locals.workspaceId, ticketId(req), input.data, res.locals.actorIdentityId) });
    },
    async remove(req: Request, res: WorkspaceResponse): Promise<void> {
      if (res.locals.workspaceRole !== 'ADMIN') throw new HttpError(403, 'Only workspace admins can delete tickets.');
      await tickets.remove(res.locals.workspaceId, ticketId(req), res.locals.actorIdentityId);
      res.status(204).end();
    },
  };
}
