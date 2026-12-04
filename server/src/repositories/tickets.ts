import { Prisma } from '@prisma/client';
import type { Ticket } from '@prisma/client';
import { database } from '../config/database.ts';
import type { TicketCreate, TicketUpdate } from '../schemas/tickets.ts';

export interface TicketRepository {
  // Fetch one extra record to determine whether another page exists.
  list(workspaceId: string, page: number, limit: number): Promise<Ticket[]>;
  get(workspaceId: string, ticketId: string): Promise<Ticket | null>;
  create(workspaceId: string, data: TicketCreate): Promise<Ticket>;
  update(workspaceId: string, ticketId: string, data: TicketUpdate): Promise<Ticket | null>;
  remove(workspaceId: string, ticketId: string): Promise<boolean>;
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
  create(workspaceId, data) {
    return database().ticket.create({
      data: {
        workspaceId,
        title: data.title,
        description: data.description,
        ...(data.status !== undefined && { status: data.status }),
        ...(data.priority !== undefined && { priority: data.priority }),
      },
    });
  },
  async update(workspaceId, ticketId, data) {
    try {
      return await database().ticket.update({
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
  },
  async remove(workspaceId, ticketId) {
    try {
      await database().ticket.delete({ where: { workspaceId_id: { workspaceId, id: ticketId } } });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') return false;
      throw error;
    }
  },
};
