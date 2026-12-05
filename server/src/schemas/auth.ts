import { z } from 'zod';

const emailSchema = z.email().max(254).transform((email) => email.toLowerCase());

export const credentialsSchema = z.strictObject({
  email: emailSchema,
  password: z.string().min(8).max(128),
});

export const workspaceSetupSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
});

export const verificationSchema = z.strictObject({
  email: emailSchema,
  code: z.string().regex(/^\d{6,10}$/),
});

export const resendVerificationSchema = z.strictObject({ email: emailSchema });

export const resetPasswordSchema = z.strictObject({
  tokenHash: z.string().min(1).max(512),
  password: z.string().min(8).max(128),
});
