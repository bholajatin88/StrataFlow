import type { Request } from 'express';
import { z } from 'zod';

export const accessCookie = 'strataflow_access';
export const refreshCookie = 'strataflow_refresh';
export const sessionCookie = 'strataflow_session';

export function readCookie(req: Request, name: string): string | undefined {
  const cookies = z.record(z.string(), z.unknown()).safeParse(req.cookies);
  if (!cookies.success) return undefined;
  const value = cookies.data[name];
  return typeof value === 'string' && value.length > 0 && value.length <= 8192 ? value : undefined;
}
