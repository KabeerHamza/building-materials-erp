import request from 'supertest';
import { expect, test } from 'vitest';
import { upgrade } from '../src/upgrade.js';
import { useApp } from './setup.js';

const t = useApp();

test('nothing is served without signing in', async () => {
  for (const path of ['customers', 'invoices', 'stock', 'backup', 'staff', 'dashboard']) {
    expect((await request(t.app).get(`/api/${path}`)).status, path).toBe(401);
  }
  const res = await request(t.app).post('/api/auth/login').send({ username: { $ne: null }, password: { $ne: null } });
  expect(res.status).toBe(400);
  expect((await request(t.app).post('/api/auth/login').send({ username: 'admin', password: 'wrong-password' })).status).toBe(401);
});

test('roles limit what the API allows, not only the menu', async () => {
  const keeper = await t.login('store');
  for (const path of ['staff', 'roles', 'backup', 'payments', 'reports/stock-worth', 'reports/sales-summary']) {
    expect((await keeper.get(`/api/${path}`)).status, path).toBe(403);
  }
  expect((await keeper.post('/api/expenses').send({ type: 'office', payee: 'Me', amount: 1, description: 'Lunch' })).status).toBe(403);
  expect((await keeper.get('/api/dashboard')).body).toBeNull();
  const stock = await keeper.get('/api/stock');
  expect(stock.body.items[0]).not.toHaveProperty('costPrice');
  expect((await t.admin.get('/api/stock')).body.items[0]).toHaveProperty('costPrice');
});

test('paying into a partner account needs the partner permission', async () => {
  const pay = (customer) => t.cashier.post('/api/payments').send({ customerId: customer._id, amount: 1000, method: 'Cash' });
  expect((await pay(await t.newCustomer(0, 'partner'))).status).toBe(403);
  expect((await pay(await t.newCustomer())).status).toBe(201);
});

test('staff see invoices of their own branch only', async () => {
  const other = await t.m.Invoice.findOne({ branch: { $ne: t.cashier.me.branch.id }, kind: 'walkin' });
  expect((await t.cashier.get(`/api/invoices/${other._id}`)).status).toBe(404);
  const list = await t.cashier.get(`/api/invoices?branch=${other.branch}&limit=200`);
  expect(list.body.items.every((i) => i.branch._id === t.cashier.me.branch.id)).toBe(true);
  expect((await t.admin.get(`/api/invoices/${other._id}`)).status).toBe(200);
});

test('invoice list totals match the rows', async () => {
  const { body } = await t.admin.get('/api/invoices?kind=partner&limit=200&status=active');
  expect(body.items.length).toBe(body.total);
  expect(body.sum).toBe(body.items.reduce((s, i) => s + i.total, 0));
  const branch = t.cashier.me.branch.id;
  const scoped = (await t.admin.get(`/api/payments?branch=${branch}&limit=1`)).body;
  const expected = await t.m.Payment.find({ branch, status: 'active' }).lean();
  expect(Object.values(scoped.sums).reduce((a, b) => a + b, 0)).toBe(expected.reduce((s, p) => s + p.amount, 0));
});

test('nobody can grant or take over more access than they have', async () => {
  const admin = await t.login('admin');
  const { roles } = (await t.admin.get('/api/roles')).body;
  const superRole = roles.find((r) => r.isSuper);
  const branch = admin.me.branch.id;
  const person = { name: 'Rupert Oakley', username: 'rupert', password: 'long-enough-1', role: superRole._id, branch };
  expect((await admin.post('/api/staff').send(person)).status).toBe(403);
  const boss = await t.m.Staff.findOne({ username: 'superadmin' });
  expect((await admin.post(`/api/staff/${boss._id}/password`).send({ password: 'taken-over-1' })).status).toBe(403);
  expect((await admin.post('/api/roles').send({ name: 'Sneaky', permissions: ['settings.backup'] })).status).toBe(403);
});

test('suspending someone ends their access at once', async () => {
  const role = await t.m.Role.findOne({ name: 'Cashier' });
  const person = { name: 'Zanele Naidoo', username: 'zanele', role: role.id, branch: t.cashier.me.branch.id };
  const { body } = await t.admin.post('/api/staff').send({ ...person, password: 'long-enough-1' });
  const agent = await t.login('zanele', 'long-enough-1');
  expect((await agent.get('/api/auth/me')).status).toBe(200);
  expect((await t.admin.put(`/api/staff/${body.id}/active`).send({ active: false })).status).toBe(200);
  expect((await agent.get('/api/auth/me')).status).toBe(401);
});

test('changes sent from another site are refused, and the backup holds no passwords', async () => {
  expect((await t.admin.post('/api/customers').set('Origin', 'https://evil.example').send({ name: 'Nope' })).status).toBe(403);
  const { body } = await t.admin.get('/api/backup');
  expect(body.Staff.length).toBeGreaterThan(5);
  expect(JSON.stringify(body)).not.toMatch(/passwordHash|argon2/);
});

test('supply adds stock and updates prices; reports read back', async () => {
  const row = await t.stockRow();
  const res = await t.admin.post('/api/supply').send({ branch: row.branch, waybill: 'WB-1', lines: [{ product: row.product, qty: 7, costPrice: 1000, sellPrice: 1500 }] });
  expect(res.status).toBe(201);
  expect(await t.m.Inventory.findById(row._id).lean()).toMatchObject({ quantity: row.quantity + 7, costPrice: 1000, sellPrice: 1500 });
  const summary = (await t.admin.get('/api/reports/sales-summary?from=2000-01-01&to=2099-01-01')).body;
  expect(summary.totals.amount).toBe(summary.products.reduce((s, p) => s + p.amount, 0));
  expect((await t.admin.get('/api/reports/stock-worth')).body.length).toBeGreaterThan(5);
  const customer = await t.m.Customer.findOne({ ledgerSeq: { $gt: 3 } });
  const ledger = (await t.admin.get(`/api/customers/${customer.id}/ledger`)).body;
  expect(ledger.closing).toBe(customer.balance);
});

test('each staff page opens with its own permission', async () => {
  const role = await t.m.Role.create({ name: 'Help desk', permissions: ['staff.reset'] });
  const branch = t.cashier.me.branch.id;
  const add = (username, roleId) => t.admin.post('/api/staff').send({ name: 'Desk Person', username, password: 'long-enough-1', role: String(roleId), branch });
  await add('desk', role._id);
  const { body: { id } } = await add('helped', role._id);
  const desk = await t.login('desk', 'long-enough-1');
  expect(desk.me.menu.map((m) => m.path)).toEqual(['/staff/reset']);
  expect((await desk.get('/api/staff')).status).toBe(200);
  expect((await desk.post(`/api/staff/${id}/password`).send({ password: 'changed-it-1' })).status).toBe(200);
  await t.login('helped', 'changed-it-1');
  expect((await desk.put(`/api/staff/${id}/active`).send({ active: false })).status).toBe(403);
  const own = t.admin.me.id;
  expect((await t.admin.put(`/api/staff/${own}/active`).send({ active: false })).status).toBe(400);
  expect((await desk.post('/api/staff').send({})).status).toBe(403);
});

test('an older database gets the new pages once, for the roles that had them', async () => {
  const make = (name, permissions) => t.m.Role.create({ name, permissions });
  const [keeper, clerk] = [await make('Old keeper', ['inventory.supply', 'inventory.prices']), await make('Old clerk', ['sales.create'])];
  await upgrade();
  const keys = async (r) => [...(await t.m.Role.findById(r._id)).permissions].sort();
  const full = ['inventory.prices', 'inventory.prices.audit', 'inventory.prices.product', 'inventory.supply', 'inventory.supply.batch'];
  expect(await keys(keeper)).toEqual(full);
  expect(await keys(clerk)).toEqual(['sales.create']);
  await t.m.Role.updateOne({ _id: keeper._id }, { $pull: { permissions: 'inventory.supply.batch' } });
  await upgrade();
  expect(await keys(keeper)).not.toContain('inventory.supply.batch');
});
