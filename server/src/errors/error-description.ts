import Anthropic from '@anthropic-ai/sdk';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';

export function describeError(error: unknown): string {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return /^P\d{4}$/.test(error.code) ? `Prisma error ${error.code}` : 'Prisma request error';
  }
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return error.errorCode && /^P\d{4}$/.test(error.errorCode)
      ? `Prisma initialization error ${error.errorCode}`
      : 'Prisma initialization error';
  }
  if (error instanceof Anthropic.APIError) {
    return Number.isInteger(error.status) && error.status >= 100 && error.status <= 599
      ? `Anthropic API error ${error.status}`
      : 'Anthropic API error';
  }
  if (error instanceof ZodError) return 'Validation error';
  if (error instanceof TypeError) return 'TypeError';
  if (error instanceof RangeError) return 'RangeError';
  if (error instanceof Error) return 'Error';
  return 'Unknown error';
}
