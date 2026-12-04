import { z } from 'zod';
import { createApp } from './app.ts';

if (process.env['NODE_ENV'] === 'production') {
  throw new Error('This unauthenticated development server must not run in production.');
}

const port = z.coerce.number().int().min(1).max(65535).parse(process.env['PORT'] ?? 3000);
createApp().listen(port, '127.0.0.1', () => {
  console.log(`Development API listening on http://127.0.0.1:${port}`);
});
