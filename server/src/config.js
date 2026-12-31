import { randomBytes } from 'node:crypto';

const env = process.env;
const production = env.NODE_ENV === 'production';

if (production && (!env.SESSION_SECRET || env.SESSION_SECRET.startsWith('change-me'))) {
  throw new Error('Set SESSION_SECRET to a long random string before running in production.');
}

export const config = {
  production,
  port: Number(env.PORT) || 5000,
  mongoUri: env.MONGO_URI || 'mongodb://127.0.0.1:27017/building_materials_demo',
  // Without a configured secret, sessions simply end when the server restarts.
  sessionSecret: env.SESSION_SECRET || randomBytes(32).toString('hex'),
  cookieSecure: env.COOKIE_SECURE === 'true',
  trustProxy: Number(env.TRUST_PROXY) || 0,
  timezone: env.BUSINESS_TZ || 'Africa/Lagos',
  // The browser signs out after 10 idle minutes; the server allows one more so the two never disagree.
  idleMs: 11 * 60 * 1000,
};
