import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { App } from '../../app';
import { apiTimeoutInterceptor } from '../../core/api-timeout.interceptor';
import { credentialsInterceptor } from '../../core/credentials.interceptor';

describe('Ticket management', () => {
  let fixture: ComponentFixture<App>;
  let http: HttpTestingController;

  const session = {
    user: { id: 'user-1', email: 'user@example.com' },
    workspaces: [
      { id: 'workspace-1', name: 'Team A', role: 'ADMIN' },
      { id: 'workspace-2', name: 'Team B', role: 'MEMBER' },
    ],
    needsWorkspace: false,
  };
  const ticket = {
    id: 'ticket-1',
    workspaceId: 'workspace-1',
    title: 'First issue',
    description: 'Details',
    status: 'OPEN',
    priority: 'MEDIUM',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  function element<T extends Element>(selector: string): T {
    const result = fixture.nativeElement.querySelector(selector) as T | null;
    if (!result) throw new Error(`Missing element: ${selector}`);
    return result;
  }

  function click(text: string): void {
    const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'));
    const button = buttons.find((candidate) => candidate.textContent?.trim() === text);
    if (!button) throw new Error(`Missing button: ${text}`);
    button.click();
    fixture.detectChanges();
  }

  function enter(selector: string, value: string): void {
    const input = element<HTMLInputElement | HTMLTextAreaElement>(selector);
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  function submit(): void {
    element<HTMLFormElement>('app-ticket-board form').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
  }

  function expectPage(workspace: string, page: number) {
    return http.expectOne((request) =>
      request.url === `/api/workspaces/${workspace}/tickets` && request.params.get('page') === String(page),
    );
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(withInterceptors([credentialsInterceptor, apiTimeoutInterceptor])), provideHttpClientTesting()],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    http.expectOne('/api/auth/me').flush(session);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('creates, edits, and confirms deletion within the selected workspace', () => {
    click('Team A');
    const initial = expectPage('workspace-1', 1);
    expect(initial.request.withCredentials).toBe(true);
    initial.flush({ tickets: [], page: 1, limit: 20, hasNextPage: false });
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-ticket-board form')).toBeNull();
    click('Create ticket');
    expect(fixture.nativeElement.querySelector('.ticket-list')).toBeNull();
    enter('#ticket-title', 'First issue');
    enter('#ticket-description', 'Details');
    submit();
    const create = http.expectOne('/api/workspaces/workspace-1/tickets');
    expect(create.request.method).toBe('POST');
    expect(create.request.body).toEqual({ title: 'First issue', description: 'Details', status: 'OPEN', priority: 'MEDIUM' });
    expect(element<HTMLButtonElement>('.sign-out').disabled).toBe(true);
    create.flush({ ticket }, { status: 201, statusText: 'Created' });
    expectPage('workspace-1', 1).flush({ tickets: [ticket], page: 1, limit: 20, hasNextPage: false });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-ticket-board form')).toBeNull();

    click('Edit');
    expect(element<HTMLInputElement>('#ticket-title').value).toBe('First issue');
    expect(fixture.nativeElement.querySelector('.ticket-list')).toBeNull();
    enter('#ticket-title', 'Updated issue');
    submit();
    const update = http.expectOne('/api/workspaces/workspace-1/tickets/ticket-1');
    expect(update.request.method).toBe('PATCH');
    expect(update.request.body.title).toBe('Updated issue');
    update.flush({ ticket: { ...ticket, title: 'Updated issue' } });
    expectPage('workspace-1', 1).flush({ tickets: [{ ...ticket, title: 'Updated issue' }], page: 1, limit: 20, hasNextPage: false });
    fixture.detectChanges();
    expect(element('.ticket-list').textContent).toContain('Updated issue');

    click('Delete');
    expect(element('app-ticket-board').textContent).toContain('related AI audit logs');
    click('Cancel delete');
    http.expectNone('/api/workspaces/workspace-1/tickets/ticket-1');
    click('Delete');
    click('Confirm delete');
    const deletion = http.expectOne('/api/workspaces/workspace-1/tickets/ticket-1');
    expect(deletion.request.method).toBe('DELETE');
    deletion.flush(null, { status: 204, statusText: 'No Content' });
    expectPage('workspace-1', 1).flush({ tickets: [], page: 1, limit: 20, hasNextPage: false });
    fixture.detectChanges();
    expect(element('[role="status"]').textContent).toContain('Ticket deleted');
    expect(element('.ticket-list').textContent).not.toContain('Updated issue');
  });

  it('discards an old workspace request when switching workspaces', () => {
    click('Team A');
    const oldRequest = expectPage('workspace-1', 1);
    click('Team B');
    expect(oldRequest.cancelled).toBe(true);
    expectPage('workspace-2', 1).flush({ tickets: [], page: 1, limit: 20, hasNextPage: false });
    fixture.detectChanges();
    expect(element('app-ticket-board').textContent).toContain('Tickets: Team B');
    expect(element('app-ticket-board').textContent).not.toContain('First issue');
  });

  it('does not offer ticket deletion to workspace members', () => {
    click('Team B');
    expectPage('workspace-2', 1).flush({ tickets: [{ ...ticket, workspaceId: 'workspace-2' }], page: 1, limit: 20, hasNextPage: false });
    fixture.detectChanges();
    const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('app-ticket-board button'));
    expect(buttons.some((button) => button.textContent?.trim() === 'Delete')).toBe(false);
    expect(buttons.some((button) => button.textContent?.trim() === 'Edit')).toBe(true);
  });

  it('keeps entered data and displays errors when a ticket cannot be created', () => {
    click('Team A');
    expectPage('workspace-1', 1).flush({ tickets: [], page: 1, limit: 20, hasNextPage: false });
    fixture.detectChanges();
    click('Create ticket');
    enter('#ticket-title', '   ');
    enter('#ticket-description', 'Details');
    submit();
    http.expectNone((request) => request.method === 'POST' && request.url.endsWith('/tickets'));
    expect(element('app-ticket-board').textContent).toContain('Enter a title');

    enter('#ticket-title', 'An issue');
    submit();
    http.expectOne('/api/workspaces/workspace-1/tickets').flush(
      { error: 'Could not create ticket.' },
      { status: 500, statusText: 'Server Error' },
    );
    fixture.detectChanges();
    expect(element('[role="alert"]').textContent).toContain('Could not create ticket.');
    expect(element<HTMLInputElement>('#ticket-title').value).toBe('An issue');
    expect(element<HTMLButtonElement>('.sign-out').disabled).toBe(false);
  });

  it('returns from ticket forms to the list and clears the draft', () => {
    click('Team A');
    expectPage('workspace-1', 1).flush({ tickets: [ticket], page: 1, limit: 20, hasNextPage: false });
    fixture.detectChanges();
    click('Create ticket');
    enter('#ticket-title', 'Draft');
    click('\u2190 Back to tickets');
    expect(fixture.nativeElement.querySelector('app-ticket-board form')).toBeNull();
    expect(element('.ticket-list').textContent).toContain('First issue');
    click('Create ticket');
    expect(element<HTMLInputElement>('#ticket-title').value).toBe('');
    click('\u2190 Back to tickets');
    click('Edit');
    enter('#ticket-title', 'Unsaved change');
    click('\u2190 Back to tickets');
    expect(element('.ticket-list').textContent).toContain('First issue');
    click('Edit');
    expect(element<HTMLInputElement>('#ticket-title').value).toBe('First issue');
  });

  it('shows full ticket details and edits from the details view', () => {
    click('Team A');
    const longTicket = { ...ticket, description: `First line\n${'Details '.repeat(100)}last line` };
    expectPage('workspace-1', 1).flush({ tickets: [longTicket], page: 1, limit: 20, hasNextPage: false });
    fixture.detectChanges();
    click('View');
    expect(fixture.nativeElement.querySelector('.ticket-list')).toBeNull();
    expect(element('.ticket-details .description').textContent).toBe(longTicket.description);
    expect(element('.ticket-details').textContent).toContain('MEDIUM');
    click('Edit ticket');
    expect(element<HTMLTextAreaElement>('#ticket-description').value).toBe(longTicket.description);
    enter('#ticket-title', 'Unsaved');
    click('\u2190 Back to ticket');
    expect(element('.ticket-details').textContent).toContain('First issue');
    click('Edit ticket');
    enter('#ticket-title', 'Saved from details');
    submit();
    http.expectOne('/api/workspaces/workspace-1/tickets/ticket-1').flush({ ticket: { ...longTicket, title: 'Saved from details' } });
    expectPage('workspace-1', 1).flush({ tickets: [{ ...longTicket, title: 'Saved from details' }], page: 1, limit: 20, hasNextPage: false });
    fixture.detectChanges();
    expect(element('.ticket-list').textContent).toContain('Saved from details');
    click('View');
    click('\u2190 Back to tickets');
    expect(element('.ticket-list').textContent).toContain('Saved from details');
  });

  it('refreshes an expired session and retries the requested page after a load error', () => {
    click('Team A');
    expectPage('workspace-1', 1).flush({ tickets: Array.from({ length: 20 }, (_, id) => ({ ...ticket, id: String(id) })), page: 1, limit: 20, hasNextPage: true });
    fixture.detectChanges();
    click('Next');
    expectPage('workspace-1', 2).flush({}, { status: 401, statusText: 'Unauthorized' });
    http.expectOne('/api/auth/refresh').flush({});
    expectPage('workspace-1', 2).flush({ error: 'Could not load tickets.' }, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(element('[role="alert"]').textContent).toContain('Could not load tickets.');
    click('Retry loading tickets');
    expectPage('workspace-1', 2).flush({ tickets: [], page: 2, limit: 20, hasNextPage: false });
    fixture.detectChanges();
    expect(element('app-ticket-board').textContent).toContain('Page 2');
  });

  it('shows only available page controls, including for a full last page', () => {
    click('Team A');
    const fullPage = Array.from({ length: 20 }, (_, id) => ({ ...ticket, id: String(id) }));
    expectPage('workspace-1', 1).flush({ tickets: fullPage, page: 1, limit: 20, hasNextPage: false });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.pagination')).toBeNull();

    click('Team B');
    expectPage('workspace-2', 1).flush({ tickets: fullPage, page: 1, limit: 20, hasNextPage: true });
    fixture.detectChanges();
    expect(element('.pagination').textContent).not.toContain('Previous');
    click('Next');
    expectPage('workspace-2', 2).flush({ tickets: [ticket], page: 2, limit: 20, hasNextPage: false });
    fixture.detectChanges();
    expect(element('.pagination').textContent).toContain('Page 2');
    expect(element('.pagination').textContent).not.toContain('Next');
    click('Previous');
    expectPage('workspace-2', 1).flush({ tickets: fullPage, page: 1, limit: 20, hasNextPage: true });
    fixture.detectChanges();
    expect(element('.pagination').textContent).toContain('Next');
  });
});
