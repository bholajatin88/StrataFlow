import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

let prisma: PrismaClient | undefined;

export function database(): PrismaClient {
  if (!prisma) {
    const connectionString = process.env['DATABASE_URL'];
    if (!connectionString) throw new Error('DATABASE_URL must be configured.');
    const adapter = new PrismaPg({ connectionString, connectionTimeoutMillis: 5000 });
    prisma = new PrismaClient({ adapter });
  }
  return prisma;
}
