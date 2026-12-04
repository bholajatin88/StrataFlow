import type { Request } from 'express';
import { HttpError } from '../errors/http-error.ts';

export function requireJson(req: Request): void {
  if (!req.is('application/json')) throw new HttpError(415, 'Content-Type must be application/json.');
}
