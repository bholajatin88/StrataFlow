import { HttpErrorResponse } from '@angular/common/http';

export function httpErrorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) return 'Cannot reach the server. Check that the local API is running.';
    const body: unknown = error.error;
    if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') {
      return body.error;
    }
  }
  return 'Something went wrong. Please try again.';
}
