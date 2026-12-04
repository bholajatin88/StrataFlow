export const ticketStatuses = ['OPEN', 'IN_PROGRESS', 'RESOLVED'] as const;
export const ticketPriorities = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;

export type TicketStatus = (typeof ticketStatuses)[number];
export type TicketPriority = (typeof ticketPriorities)[number];

export interface TicketInput {
  title: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
}

export interface Ticket extends TicketInput {
  id: string;
  workspaceId: string;
  createdAt: string;
  updatedAt: string;
}

export interface TicketPage {
  tickets: Ticket[];
  page: number;
  limit: number;
  hasNextPage: boolean;
}
