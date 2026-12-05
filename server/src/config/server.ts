import { z } from 'zod';

export function serverConfig(env: NodeJS.ProcessEnv = process.env) {
  const port = z.coerce.number().int().min(1).max(65535).parse(env['PORT'] ?? 3000);
  if (env['NODE_ENV'] !== 'production') return { port, host: '127.0.0.1' };

  if (env['PUBLIC_SERVER_ENABLED'] !== 'true') {
    throw new Error('Public production startup requires PUBLIC_SERVER_ENABLED=true.');
  }
  if (env['SECURE_COOKIES'] !== 'true') {
    throw new Error('Production requires SECURE_COOKIES=true.');
  }
  const clientOrigin = env['CLIENT_ORIGIN'];
  if (!clientOrigin || !URL.canParse(clientOrigin) ||
      new URL(clientOrigin).protocol !== 'https:' || new URL(clientOrigin).origin !== clientOrigin) {
    throw new Error('Production requires an exact HTTPS CLIENT_ORIGIN.');
  }
  const databaseUrl = env['DATABASE_URL'];
  if (!databaseUrl || !URL.canParse(databaseUrl) ||
      !['postgres:', 'postgresql:'].includes(new URL(databaseUrl).protocol)) {
    throw new Error('Production requires a PostgreSQL DATABASE_URL.');
  }
  const supabaseUrl = env['SUPABASE_URL'];
  if (!supabaseUrl || !URL.canParse(supabaseUrl) || new URL(supabaseUrl).protocol !== 'https:' ||
      !env['SUPABASE_PUBLISHABLE_KEY']) {
    throw new Error('Production requires HTTPS SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.');
  }
  if (!env['SESSION_ENCRYPTION_KEY'] || !/^[0-9a-f]{64}$/i.test(env['SESSION_ENCRYPTION_KEY'])) {
    throw new Error('Production requires SESSION_ENCRYPTION_KEY as 32 bytes in hexadecimal.');
  }
  return { port, host: '0.0.0.0' };
}
