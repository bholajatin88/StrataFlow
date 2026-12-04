import { z } from 'zod';

export const analysisInputSchema = z.strictObject({
  text: z.string().trim().min(1).max(10_000),
});

export const analysisSchema = z.strictObject({
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']),
  summary: z.string().trim().min(1).max(1000),
  nextActions: z.array(z.string().trim().min(1).max(500)).min(1).max(5),
});

export type Analysis = z.infer<typeof analysisSchema>;
