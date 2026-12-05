import { createApp } from './app.ts';
import { serverConfig } from './config/server.ts';
import { startAuditRetention } from './services/audit-retention.ts';
import { startAuthRateLimitCleanup } from './services/auth-rate-limit.ts';

const { port, host } = serverConfig();
createApp().listen(port, host, () => {
  console.log(`API listening on ${host}:${port}`);
  if (process.env['DATABASE_URL']) startAuditRetention();
  if (process.env['NODE_ENV'] === 'production') startAuthRateLimitCleanup();
});
