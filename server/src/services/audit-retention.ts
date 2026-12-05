import { database } from '../config/database.ts';
import { describeError } from '../errors/error-description.ts';

const retentionMs = 90 * 24 * 60 * 60 * 1000;
const batchSize = 1000;
const dailyMs = 24 * 60 * 60 * 1000;
const retryMs = 60 * 60 * 1000;

export async function deleteExpiredAuditBatch(now: Date): Promise<boolean> {
  const cutoff = new Date(now.getTime() - retentionMs);
  const events = await database().auditEvent.findMany({
    where: { createdAt: { lt: cutoff } },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
    take: batchSize,
  });
  if (events.length > 0) {
    await database().auditEvent.deleteMany({
      where: { id: { in: events.map((event) => event.id) }, createdAt: { lt: cutoff } },
    });
  }
  return events.length === batchSize;
}

export function startAuditRetention(): void {
  const run = async (): Promise<void> => {
    let delay: number;
    try {
      delay = await deleteExpiredAuditBatch(new Date()) ? 1000 : dailyMs;
    } catch (error) {
      console.error(`Audit retention cleanup failed: ${describeError(error)}.`);
      delay = retryMs;
    }
    setTimeout(() => { void run(); }, delay).unref();
  };
  void run();
}
