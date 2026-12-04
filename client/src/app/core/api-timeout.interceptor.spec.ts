import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { apiTimeoutInterceptor } from './api-timeout.interceptor';
import { credentialsInterceptor } from './credentials.interceptor';

describe('API timeout', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('aborts API requests at 60 seconds without timing out non-API requests', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => {
      const signal = init?.signal;
      if (!signal) throw new Error('Expected an abort signal');
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([credentialsInterceptor, apiTimeoutInterceptor]))],
    });
    const http = TestBed.inject(HttpClient);
    const apiErrors: unknown[] = [];
    const otherErrors: unknown[] = [];
    http.post('/api/auth/register', {}).subscribe({ error: (error: unknown) => apiErrors.push(error) });
    const other = http.get('/assets/config.json').subscribe({ error: (error: unknown) => otherErrors.push(error) });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(59_999);
    expect(apiErrors).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(apiErrors).toHaveLength(1);
    expect(apiErrors[0]).toBeInstanceOf(HttpErrorResponse);
    expect(apiErrors[0]).toMatchObject({ status: 0, error: { name: 'TimeoutError' } });
    expect(otherErrors).toHaveLength(0);
    other.unsubscribe();
  });
});
