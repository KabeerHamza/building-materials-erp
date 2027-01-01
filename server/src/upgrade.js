import { Counter, Role } from './models/index.js';

/** Pages that used to be part of another page, and the key that gave access to them then. */
const SPLIT = {
  'staff.manage': ['staff.reset', 'staff.suspend'], 'inventory.stock': ['inventory.stock.search'], 'inventory.supply': ['inventory.supply.batch'],
  'inventory.prices': ['inventory.prices.product', 'inventory.prices.audit'], 'expense.list': ['expense.daily'], 'audit.summary': ['audit.daily'],
};

/** Brings an existing database up to date, once, so nobody loses a page they could open before. */
export async function upgrade() {
  const { n = 0 } = await Counter.findById('upgrade').lean() ?? {};
  if (n >= 1) return;
  for (const [key, added] of Object.entries(SPLIT)) await Role.updateMany({ permissions: key }, { $addToSet: { permissions: { $each: added } } });
  await Counter.updateOne({ _id: 'upgrade' }, { $set: { n: 1 } }, { upsert: true });
}
