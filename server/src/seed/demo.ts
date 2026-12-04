import { createHash } from 'node:crypto';
import type { PrismaClient, TicketPriority, TicketStatus } from '@prisma/client';
import type { SupabaseClient } from '@supabase/supabase-js';

const marker = 'strataflow-demo-v1';
const workspaceNames = ['Customer Support', 'Product Development', 'Operations', 'Engineering', 'Internal Tools'];
const ticketTitles = [
  'Investigate sign-in issue', 'Improve onboarding instructions', 'Review dashboard performance',
  'Update notification preferences', 'Fix mobile layout', 'Document account setup',
  'Investigate delayed responses', 'Review accessibility feedback', 'Add search filters',
  'Resolve duplicate notifications', 'Improve error messages', 'Review permissions',
  'Update support documentation', 'Investigate report discrepancy', 'Improve loading feedback',
  'Review email delivery', 'Fix navigation issue', 'Plan usability improvements',
  'Investigate failed request', 'Review ticket workflow',
];
const statuses: TicketStatus[] = ['OPEN', 'IN_PROGRESS', 'RESOLVED'];
const priorities: TicketPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

function providerError(error: { status?: number | undefined; code?: string | undefined }): string {
  const code = error.code && /^[a-z][a-z0-9_]{0,63}$/.test(error.code) ? error.code : 'unknown';
  return `status: ${error.status ?? 'unknown'}, code: ${code}`;
}

function demoUserId(index: number): string {
  const hash = createHash('sha256').update(`${marker}:user:${index}`).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

function workspaceId(index: number): string {
  return `strataflow-demo-workspace-${index + 1}`;
}

export async function seedDemo(
  admin: SupabaseClient['auth']['admin'],
  database: PrismaClient,
  password: string,
  email: string,
): Promise<void> {
  const [local, domain] = email.toLowerCase().split('@');
  const users: { id: string; email: string }[] = [];
  for (let index = 0; index < 10; index++) {
    const id = demoUserId(index);
    const userEmail = `${local}+strataflow-demo-${index + 1}@${domain}`;
    const existing = await admin.getUserById(id);
    let user = existing.data.user;
    if (existing.error) {
      if (existing.error.status !== 404) {
        throw new Error(`Could not look up demo user ${index + 1} (${providerError(existing.error)}).`);
      }
      const created = await admin.createUser({
        id, email: userEmail, password, email_confirm: true, app_metadata: { strataflow_seed: marker },
      });
      if (created.error) {
        throw new Error(`Could not create demo user ${index + 1} (${providerError(created.error)}).`);
      }
      user = created.data.user;
    }
    if (!user || user.id !== id || user.email?.toLowerCase() !== userEmail ||
      user.app_metadata['strataflow_seed'] !== marker || !user.email_confirmed_at) {
      throw new Error(`Demo user ${index + 1} conflicts with an existing Supabase account.`);
    }
    users.push({ id, email: userEmail });
  }

  await database.$transaction(async (tx) => {
    for (const user of users) {
      const existing = await tx.user.findUnique({ where: { id: user.id } });
      if (existing && existing.email !== user.email) {
        throw new Error('A demo user ID conflicts with an existing database user.');
      }
      await tx.user.upsert({ where: { id: user.id }, create: user, update: {} });
    }

    for (let index = 0; index < workspaceNames.length; index++) {
      const id = workspaceId(index);
      const name = workspaceNames[index]!;
      const adminId = users[index * 2]!.id;
      const existing = await tx.workspace.findUnique({
        where: { id },
        include: { members: { where: { userId: adminId, role: 'ADMIN' } } },
      });
      if (existing && (existing.name !== name || existing.members.length !== 1)) {
        throw new Error(`Demo workspace ${index + 1} conflicts with an existing workspace.`);
      }
      if (!existing) {
        await tx.workspace.create({ data: { id, name, members: { create: { userId: adminId, role: 'ADMIN' } } } });
      }
      await tx.workspaceMember.createMany({
        data: [index * 2 + 1, (index * 2 + 2) % 10, (index * 2 + 3) % 10].map((memberIndex) => ({
          userId: users[memberIndex]!.id, workspaceId: id, role: 'MEMBER',
        })),
        skipDuplicates: true,
      });
      const tickets = ticketTitles.map((title, ticketIndex) => ({
        id: `strataflow-demo-ticket-${index + 1}-${ticketIndex + 1}`,
        workspaceId: id,
        title,
        description: `Demo task for ${name}: ${title.toLowerCase()}. Review the details, identify the cause, and record the next steps.`,
        status: statuses[(ticketIndex + index) % statuses.length]!,
        priority: priorities[(ticketIndex + index) % priorities.length]!,
      }));
      const existingTickets = await tx.ticket.findMany({
        where: { id: { in: tickets.map((ticket) => ticket.id) } },
        select: { id: true, workspaceId: true },
      });
      if (existingTickets.some((ticket) => ticket.workspaceId !== id)) {
        throw new Error(`A demo ticket ID conflicts with an existing ticket in workspace ${index + 1}.`);
      }
      await tx.ticket.createMany({ data: tickets, skipDuplicates: true });
    }
  }, { timeout: 60_000 });
}
