import type { ErrorRequestHandler } from 'express';
import { HttpError } from '../errors/http-error.ts';

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  if (error instanceof SyntaxError && 'body' in error) {
    res.status(400).json({ error: 'Invalid JSON.' });
    return;
  }
  if (typeof error === 'object' && error !== null && 'status' in error && error.status === 413) {
    res.status(413).json({ error: 'Request body is too large.' });
    return;
  }
  console.error('Request failed:', error);
  res.status(500).json({ error: 'Internal server error.' });
};
