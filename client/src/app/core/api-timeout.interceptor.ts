import type { HttpInterceptorFn } from '@angular/common/http';

export const apiTimeoutInterceptor: HttpInterceptorFn = (request, next) => {
  if (request.url.startsWith('/api/')) {
    return next(request.clone({ timeout: 60_000 }));
  }
  return next(request);
};
