import { Prisma } from '@prisma/client';
import type { Ticket } from '@prisma/client';
import { database } from '../config/database.ts';
import type { TicketCreate, TicketUpdate } from '../schemas/tickets.ts';

export interface TicketRepository {
  // Fetch one extra record to determine whether another page exists.
  list(workspaceId: string, page: number, limit: number): Promise<Ticket[]>;
  get(workspaceId: string, ticketId: string): Promise<Ticket | null>;
  create(workspaceId: string, data: TicketCreate, actorIdentityId: string): Promise<Ticket>;
  update(workspaceId: string, ticketId: string, data: TicketUpdate, actorIdentityId: string): Promise<Ticket | null>;
  remove(workspaceId: string, ticketId: string, actorIdentityId: string): Promise<boolean>;
}

export const ticketRepository: TicketRepository = {
  list(workspaceId, page, limit) {
    return database().ticket.findMany({
      where: { workspaceId },
      skip: (page - 1) * limit,
      take: limit + 1,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  },
  get(workspaceId, ticketId) {
    return database().ticket.findUnique({ where: { workspaceId_id: { workspaceId, id: ticketId } } });
  },
  create(workspaceId, data, actorIdentityId) {
    return database().$transaction(async (tx) => {
      const ticket = await tx.ticket.create({
        data: {
          workspaceId,
          title: data.title,
          description: data.description,
          ...(data.status !== undefined && { status: data.status }),
          ...(data.priority !== undefined && { priority: data.priority }),
        },
      });
      await tx.auditEvent.create({
        data: { action: 'ticket.create', outcome: 'SUCCESS', actorIdentityId, workspaceId, targetType: 'ticket', targetId: ticket.id },
      });
      return ticket;
    });
  },
  async update(workspaceId, ticketId, data, actorIdentityId) {
    return database().$transaction(async (tx) => {
      let ticket: Ticket;
      try {
        ticket = await tx.ticket.update({
          where: { workspaceId_id: { workspaceId, id: ticketId } },
          data: {
            ...(data.title !== undefined && { title: data.title }),
            ...(data.description !== undefined && { description: data.description }),
            ...(data.status !== undefined && { status: data.status }),
            ...(data.priority !== undefined && { priority: data.priority }),
          },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') return null;
        throw error;
      }
      await tx.auditEvent.create({
        data: { action: 'ticket.update', outcome: 'SUCCESS', actorIdentityId, workspaceId, targetType: 'ticket', targetId: ticket.id },
      });
      return ticket;
    });
  },
  async remove(workspaceId, ticketId, actorIdentityId) {
    return database().$transaction(async (tx) => {
      try {
        await tx.ticket.delete({ where: { workspaceId_id: { workspaceId, id: ticketId } } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') return false;
        throw error;
      }
      await tx.auditEvent.create({
        data: { action: 'ticket.delete', outcome: 'SUCCESS', actorIdentityId, workspaceId, targetType: 'ticket', targetId: ticketId },
      });
      return true;
    });
  },
};
