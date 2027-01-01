import { expect, test } from 'vitest';
import { dayOf } from '../src/lib/dates.js';
import { useApp } from './setup.js';

const t = useApp();

test('roles list who holds them and which ones are locked', async () => {
  const { roles, staff } = (await t.admin.get('/api/roles')).body;
  expect(roles.find((r) => r.isSuper).locked).toMatch(/Full access/);
  const cashier = roles.find((r) => r.name === 'Cashier');
  expect(cashier.locked).toBe('');
  expect(staff.filter((s) => s.role === cashier._id).length).toBe(await t.m.Staff.countDocuments({ role: cashier._id, active: true }));
  expect(staff[0]).not.toHaveProperty('passwordHash');
  const empty = await t.admin.put(`/api/roles/${cashier._id}`).send({ name: 'Cashier', isAdmin: false, permissions: [] });
  expect(empty.status).toBe(400);
});

test('an unfinished sale is listed as a draft and can be emptied on its own', async () => {
  await t.cashier.delete('/api/cart');
  const [one, two] = [await t.newCustomer(), await t.newCustomer()];
  for (const customer of [one, two]) {
    const row = await t.stockRow();
    const add = await t.cashier.post('/api/cart').send({ kind: 'regular', customerId: customer._id, product: row.product, branch: row.branch, qty: 2, price: 5000 });
    expect(add.status).toBe(201);
  }
  const drafts = async () => (await t.cashier.get('/api/cart/drafts')).body;
  const before = await drafts();
  expect(before.length).toBe(2);
  expect(before.find((d) => d.customer._id === one._id)).toMatchObject({ kind: 'regular', lines: 1, total: 10000 });
  expect((await t.admin.get('/api/cart/drafts')).body).toEqual([]);
  expect((await t.cashier.delete('/api/cart?kind=regular')).status).toBe(400);
  expect((await t.cashier.delete(`/api/cart?kind=regular&customerId=${one._id}`)).body.removed).toBe(1);
  expect((await drafts()).map((d) => d.customer._id)).toEqual([two._id]);
});

test('payment tabs add up to the register', async () => {
  const get = async (tab) => (await t.admin.get(`/api/payments?limit=200&tab=${tab}`)).body;
  const [all, cash, bank, reversed] = await Promise.all(['all', 'cash', 'bank', 'reversed'].map(get));
  expect(all.counts).toEqual({ all: all.total, cash: cash.total, bank: bank.total, reversed: reversed.total });
  expect(all.total).toBe(cash.total + bank.total + reversed.total);
  const spent = await t.m.Expense.find().lean();
  expect(all.expenses).toBe(spent.reduce((s, e) => s + e.amount, 0));
});

test('someone who only records payments sees today only, and no partner payments', async () => {
  const role = await t.m.Role.create({ name: 'Till', permissions: ['payment.create'] });
  const person = { name: 'Lwazi Khumalo', username: 'lwazi', password: 'long-enough-1', role: String(role._id), branch: t.cashier.me.branch.id };
  expect((await t.admin.post('/api/staff').send(person)).status).toBe(201);
  const till = await t.login('lwazi', 'long-enough-1');
  const customer = await t.newCustomer();
  expect((await till.post('/api/payments').send({ customerId: customer._id, amount: 700, method: 'Cash' })).status).toBe(201);
  const { items } = (await till.get('/api/payments?from=2000-01-01&type=partner,regular,walkin&limit=200')).body;
  expect(items.length).toBeGreaterThan(0);
  expect(items.every((p) => p.day === dayOf() && p.customerType !== 'partner')).toBe(true);
  expect((await till.get('/api/payments?type=partner')).body.items).toEqual([]);
});

test('register cards match the records, and sorting works', async () => {
  const sum = (rows, key) => rows.reduce((s, r) => s + r[key], 0);
  const customers = await t.m.Customer.find({ type: 'regular' }).lean();
  const owing = customers.filter((c) => c.balance < 0);
  const cards = (await t.cashier.get('/api/customers/summary?type=regular')).body;
  expect(cards.negative).toEqual({ count: owing.length, total: sum(owing, 'balance') });
  expect(cards.positive.count + cards.negative.count).toBe(customers.length);
  const sorted = (await t.admin.get('/api/customers?type=regular&sort=balance&limit=200')).body.items.map((c) => c.balance);
  expect(sorted).toEqual([...sorted].sort((a, b) => a - b));

  const stock = (await t.admin.get('/api/stock?limit=1')).body.stats;
  const level = async (l) => (await t.admin.get(`/api/stock?limit=1&level=${l}`)).body.total;
  expect([await level('low'), await level('out'), await level('in')]).toEqual([stock.low, stock.out, stock.all - stock.low - stock.out]);
  expect((await t.cashier.get('/api/stock?limit=1')).body.stats).not.toHaveProperty('cost');

  const { body } = await t.admin.get('/api/invoices?limit=1&status=cancelled');
  expect(body.total).toBe(body.cancelled.count);
  expect(body.active.count).toBe(await t.m.Invoice.countDocuments({ status: 'active', kind: { $ne: 'estimate' } }));
  const staff = (await t.admin.get('/api/staff?active=yes')).body;
  expect(staff.total).toBe(staff.counts.active);
});
