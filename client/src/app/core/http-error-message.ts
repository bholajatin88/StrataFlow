import { HttpErrorResponse } from '@angular/common/http';

export function isRequestTimeout(error: unknown): boolean {
  if (!(error instanceof HttpErrorResponse) || error.status !== 0) return false;
  const cause: unknown = error.error;
  return typeof cause === 'object' && cause !== null && 'name' in cause && cause.name === 'TimeoutError';
}

export function httpErrorMessage(error: unknown): string {
  if (isRequestTimeout(error)) {
    return 'The request timed out. If you made a change, check whether it completed before trying again.';
  }
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) return 'Cannot reach the server. Check that the local API is running.';
    const body: unknown = error.error;
    if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') {
      return body.error;
    }
  }
  return 'Something went wrong. Please try again.';
}
