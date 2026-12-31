import { Counter } from '../models/index.js';
import { dayOf } from './dates.js';

async function next(id) {
  const c = await Counter.findOneAndUpdate({ _id: id }, { $inc: { n: 1 } }, { upsert: true, returnDocument: 'after' });
  return c.n;
}
const pad = (n, width) => String(n).padStart(width, '0');

/** yymmdd + 001, from an atomic counter per day. Two counters can never issue the same number. */
export async function dailyNumber(prefix = '', day = dayOf()) {
  const stamp = day.slice(2).replaceAll('-', '');
  return `${prefix}${stamp}${pad(await next(`${prefix || 'I'}:${stamp}`), 3)}`;
}
export const codeNumber = async (prefix, width = 4) => `${prefix}${pad(await next(`code:${prefix}`), width)}`;
