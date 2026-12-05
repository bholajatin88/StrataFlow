import type { HttpInterceptorFn } from '@angular/common/http';

export const credentialsInterceptor: HttpInterceptorFn = (request, next) => {
  if (request.url.startsWith('/api/')) {
    const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
    return next(request.clone({
      withCredentials: true,
      ...(unsafe ? { setHeaders: { 'X-StrataFlow-Request': '1' } } : {}),
    }));
  }
  return next(request);
};
