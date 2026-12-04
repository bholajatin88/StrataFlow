import { z } from 'zod';

export const credentialsSchema = z.strictObject({
  email: z.email().max(254).transform((email) => email.toLowerCase()),
  password: z.string().min(8).max(128),
});

export const workspaceSetupSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
});

export const verificationSchema = z.strictObject({
  email: z.email().max(254).transform((email) => email.toLowerCase()),
  code: z.string().regex(/^\d{6}$/),
});
