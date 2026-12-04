import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { database } from './config/database.ts';
import { seedDemo } from './seed/demo.ts';

const url = process.env['SUPABASE_URL'];
const secretKey = process.env['SEED_SUPABASE_SECRET_KEY'];
const password = process.env['SEED_DEMO_PASSWORD'];
const email = process.env['SEED_DEMO_EMAIL']?.toLowerCase();

if (process.env['NODE_ENV'] === 'production' || process.env['SEED_DEMO_CONFIRM'] !== 'yes') {
  throw new Error('Demo seeding is for development only; set SEED_DEMO_CONFIRM=yes to continue.');
}
if (!url || !URL.canParse(url) || new URL(url).protocol !== 'https:' || !secretKey) {
  throw new Error('Set SUPABASE_URL and SEED_SUPABASE_SECRET_KEY for the development Supabase project.');
}
if (!password || password.length < 12 || password.length > 128) {
  throw new Error('SEED_DEMO_PASSWORD must contain 12 to 128 characters.');
}
const localPart = email?.split('@')[0];
const tagLength = '+strataflow-demo-10'.length;
if (!email || !localPart || !z.email().safeParse(email).success || localPart.includes('+') ||
  localPart.length + tagLength > 64 || email.length + tagLength > 254) {
  throw new Error('SEED_DEMO_EMAIL must be a valid base email without a plus tag and with room for demo aliases.');
}

const prisma = database();
const supabase = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
try {
  await prisma.$connect();
  await seedDemo(supabase.auth.admin, prisma, password, email);
  console.log('Demo seed complete: 10 users, 5 workspaces, and 100 tickets.');
  console.log('Sign in using the plus-addresses described in the README and your seed password.');
} finally {
  await prisma.$disconnect();
}
