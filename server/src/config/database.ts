import { PrismaClient } from '@prisma/client';

let prisma: PrismaClient | undefined;

export function database(): PrismaClient {
  prisma ??= new PrismaClient();
  return prisma;
}
