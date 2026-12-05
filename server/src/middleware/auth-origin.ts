import cors from 'cors';
import type { RequestHandler } from 'express';
import { HttpError } from '../errors/http-error.ts';

export function authOrigin(clientOrigin: string | undefined): RequestHandler {
  let validOrigin = false;
  if (clientOrigin) {
    try {
      const url = new URL(clientOrigin);
      validOrigin = (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === clientOrigin;
    } catch {
      validOrigin = false;
    }
  }

  const corsHandler = cors({ origin: clientOrigin, credentials: true });
  return (req, res, next) => {
    if (!clientOrigin || !validOrigin) {
      next(new HttpError(503, 'CLIENT_ORIGIN must be configured as an origin.'));
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.get('Origin') !== clientOrigin) {
      next(new HttpError(403, 'Request origin is not allowed.'));
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS' &&
      req.get('X-StrataFlow-Request') !== '1') {
      next(new HttpError(403, 'Request security header is required.'));
      return;
    }
    corsHandler(req, res, next);
  };
}
