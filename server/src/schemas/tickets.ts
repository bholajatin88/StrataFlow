import { z } from 'zod';

const ticketFields = {
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(10_000),
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED']),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']),
};

export const ticketCreateSchema = z.strictObject({
  title: ticketFields.title,
  description: ticketFields.description,
  status: ticketFields.status.optional(),
  priority: ticketFields.priority.optional(),
});

export const ticketUpdateSchema = z.strictObject(ticketFields).partial().refine(
  (value) => Object.keys(value).length > 0,
  'Provide at least one field.',
);

export const paginationSchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const identifierSchema = z.string().min(1).max(128);
export type TicketCreate = z.infer<typeof ticketCreateSchema>;
export type TicketUpdate = z.infer<typeof ticketUpdateSchema>;
