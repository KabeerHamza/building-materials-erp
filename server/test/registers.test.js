import { expect, test } from 'vitest';
import { dayOf } from '../src/lib/dates.js';
import { booksBalance, useApp } from './setup.js';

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

test('a stock count saves every row or none, and refuses figures that moved meanwhile', async () => {
  const store = await t.login('store');
  const rows = await t.m.Inventory.find({ branch: store.me.branch.id, quantity: { $gt: 5 } }).limit(3).lean();
  const count = (list, agent = store) => agent.post('/api/stock/count').send({ reason: 'Stock count', rows: list });
  const now = () => t.m.Inventory.find({ _id: { $in: rows.map((r) => r._id) } }).sort({ _id: 1 }).lean().then((x) => x.map((r) => r.quantity));
  const ask = (r, counted, was = r.quantity) => ({ id: String(r._id), was, counted });

  const stale = await count([ask(rows[0], 1), ask(rows[1], 2, rows[1].quantity + 1)]);
  expect(stale.status).toBe(409);
  expect(stale.body.moved).toEqual([{ id: String(rows[1]._id), quantity: rows[1].quantity }]);
  expect(await now()).toEqual([...rows].sort((a, b) => String(a._id).localeCompare(String(b._id))).map((r) => r.quantity));

  expect((await count([ask(rows[0], 1), ask(rows[1], 0)])).body.updated).toBe(2);
  expect(await t.qty(rows[1])).toBe(0);
  const move = await t.m.StockMove.findOne({ product: rows[1].product, branch: rows[1].branch }).sort({ _id: -1 }).lean();
  expect(move).toMatchObject({ type: 'Correction', delta: -rows[1].quantity, quantityAfter: 0, reason: 'Stock count' });
  const elsewhere = await t.m.Inventory.findOne({ branch: { $ne: store.me.branch.id } }).lean();
  expect((await count([ask(elsewhere, 1)])).status).toBe(404);
  expect((await count([ask(rows[2], 1)], t.cashier)).status).toBe(403);
  // Two people save the same row at once: only one of them wins.
  const both = await Promise.all([count([ask(rows[2], 1)]), count([ask(rows[2], 2)], t.admin)]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await booksBalance()).toEqual([]);
});

test('the product register counts what this branch has never had', async () => {
  const group = await t.m.ProductGroup.findOne().lean();
  const before = (await t.admin.get('/api/products/summary')).body;
  const made = await t.admin.post('/api/products').send({ name: 'Brand new widget', group: String(group._id) });
  expect(made.body.code).toBe(before.next);
  const after = (await t.admin.get('/api/products/summary')).body;
  expect(after).toMatchObject({ all: before.all + 1, never: before.never + 1, here: before.here });
  const tab = async (name) => (await t.admin.get(`/api/products?tab=${name}&stock=1&limit=1`)).body;
  expect([(await tab('never')).total, (await tab('here')).total, (await tab('inactive')).total]).toEqual([after.never, after.here, after.inactive]);
  expect((await tab('never')).items[0].stock).toBeNull();
  expect((await tab('here')).items[0].stock.costPrice).toBeGreaterThan(0);
  expect((await t.cashier.get('/api/products?tab=here&stock=1&limit=1')).body.items[0].stock).not.toHaveProperty('costPrice');
});

test('stock movement cards match the rows', async () => {
  const { stats, total } = (await t.admin.get('/api/stock-moves?limit=1')).body;
  const moves = await t.m.StockMove.find().lean();
  expect(total).toBe(moves.length);
  expect(stats.in - stats.out).toBe(moves.reduce((s, m) => s + m.delta, 0));
  expect(Object.values(stats.types).reduce((a, b) => a + b, 0)).toBe(stats.all);
  expect((await t.admin.get('/api/stock-moves?limit=1&tab=Correction')).body.total).toBe(stats.types.Correction);
  const supplies = (await t.admin.get('/api/stock-moves?type=Supply&limit=200')).body;
  expect(supplies.total).toBe(stats.types.Supply);
  expect(supplies.items.every((m) => m.type === 'Supply')).toBe(true);
  const store = (await (await t.login('store')).get('/api/stock-moves?limit=1')).body;
  expect(store.stats).not.toHaveProperty('value');
  const code = supplies.items[0].product.code;
  expect((await t.admin.get(`/api/stock-moves?type=Supply&q=${code}`)).body.items.every((m) => m.product.code === code)).toBe(true);
});

test('sales lines add up to the sales summary', async () => {
  const dates = 'from=2000-01-01&to=2099-01-01';
  const { totals } = (await t.admin.get(`/api/reports/sales-summary?${dates}`)).body;
  const { items, total } = (await t.admin.get(`/api/reports/sales-lines?${dates}&limit=5000`)).body;
  const sum = (key) => items.reduce((s, r) => s + r[key], 0);
  expect({ lines: total, qty: sum('qty'), amount: sum('amount'), profit: sum('profit') }).toEqual({ lines: totals.lines, qty: totals.qty, amount: totals.amount, profit: totals.profit });
  expect((await t.admin.get(`/api/reports/sales-lines?${dates}&tab=below`)).body.total).toBe(totals.below);
  expect((await t.cashier.get(`/api/reports/sales-lines?${dates}`)).status).toBe(403);
});

test('partner debits and the combined partner ledger', async () => {
  const partner = await t.newCustomer(0, 'partner');
  const before = (await t.admin.get('/api/partners/debits')).body;
  expect((await t.admin.post('/api/partners/debit').send({ customerId: partner._id, amount: 4500, description: 'Paid for sand' })).status).toBe(201);
  const after = (await t.admin.get('/api/partners/debits')).body;
  expect(after.today).toEqual({ n: before.today.n + 1, total: before.today.total + 4500 });
  expect(after.items[0]).toMatchObject({ customer: { name: partner.name }, delta: -4500, note: 'Paid for sand' });
  expect((await t.cashier.get('/api/partners/debits')).status).toBe(403);
  const all = (await t.admin.get('/api/partners/ledger')).body;
  expect(all.entries.some((e) => e.customer.code === partner.code && e.type === 'Debit')).toBe(true);
  const partners = await t.m.Customer.find({ type: 'partner' }).lean();
  expect(all).toMatchObject({ partners: partners.length, balance: partners.reduce((s, p) => s + p.balance, 0) });
  expect((await t.cashier.get('/api/partners/ledger')).status).toBe(403);
});

test('one product group moves between storekeeper groups, and renaming keeps the members', async () => {
  const group = await t.m.ProductGroup.findOne({ storeGroup: { $ne: null } }).lean();
  const put = (path, body, agent = t.admin) => agent.put(path).send(body);
  expect((await put(`/api/store-groups/${group.storeGroup}`, { name: 'Renamed store' })).status).toBe(200);
  expect(String((await t.m.ProductGroup.findById(group._id)).storeGroup)).toBe(String(group.storeGroup));
  expect((await put(`/api/product-groups/${group._id}/store-group`, { storeGroup: null })).body.storeGroup).toBeNull();
  expect((await put(`/api/product-groups/${group._id}/store-group`, { storeGroup: String(group.storeGroup) }, t.cashier)).status).toBe(403);
});

test('stock pages cover every row once, in order, and stock worth adds up', async () => {
  const inactive = await t.m.Product.findOne({ name: { $ne: 'Brand new widget' } });
  await inactive.updateOne({ active: false });
  const live = await t.m.Product.find({ active: true }).populate('group').lean();
  const byId = new Map(live.map((p) => [String(p._id), p]));
  const rows = (await t.m.Inventory.find().lean()).filter((r) => byId.has(String(r.product)));
  const pages = async (query, size) => {
    const out = [];
    for (let page = 1; ; page += 1) {
      const { body } = await t.admin.get(`/api/stock?limit=${size}&page=${page}${query}`);
      out.push(...body.items);
      if (out.length >= body.total || !body.items.length) return { out, total: body.total };
    }
  };
  const names = (list) => list.map((r) => r.product.name);
  const all = await pages('', 47);
  expect(all.total).toBe(rows.length);
  expect(new Set(all.out.map((r) => r._id)).size).toBe(rows.length);
  expect(names(all.out)).toEqual(names(all.out).toSorted());
  expect(names((await pages('&sort=-product.name', 47)).out)).toEqual(names(all.out).toReversed());
  const group = live[0].group;
  const word = group.name.split(' ')[0];
  const found = await pages(`&q=${encodeURIComponent(word)}`, 50);
  expect(found.total).toBe(rows.filter((r) => { const p = byId.get(String(r.product)); return `${p.name}|${p.description}|${p.code}|${p.group.name}`.toLowerCase().includes(word.toLowerCase()); }).length);
  expect((await pages(`&group=${group._id}`, 50)).out.every((r) => r.group._id === String(group._id))).toBe(true);
  expect((await t.admin.get('/api/stock?q=no-such-thing')).body).toMatchObject({ items: [], total: 0, stats: { all: 0 } });

  const worth = (await t.admin.get('/api/reports/stock-worth')).body;
  const every = await t.m.Inventory.find().lean();
  const sum = (list, f) => list.reduce((s, r) => s + f(r), 0);
  expect(sum(worth, (r) => r.worth)).toBe(sum(every, (r) => r.quantity * r.sellPrice));
  expect(sum(worth, (r) => r.cost)).toBe(sum(every, (r) => r.quantity * r.costPrice));
  expect(worth.map((r) => r.worth)).toEqual(worth.map((r) => r.worth).toSorted((a, b) => b - a));
});

test('the daily pages show today only to someone without the full reports', async () => {
  const role = await t.m.Role.create({ name: 'Day clerk', permissions: ['expense.daily', 'audit.daily'] });
  await t.admin.post('/api/staff').send({ name: 'Day Clerk', username: 'dayclerk', password: 'long-enough-1', role: String(role._id), branch: t.cashier.me.branch.id });
  const clerk = await t.login('dayclerk', 'long-enough-1');
  await t.admin.post('/api/expenses').send({ type: 'office', payee: 'Fuel stop', amount: 2500, description: 'Diesel', approvedBy: 'Manager' });
  const year = 'from=2000-01-01&to=2099-01-01&limit=5000';
  expect((await clerk.get(`/api/expenses?${year}`)).status).toBe(403);
  const spent = (await clerk.get(`/api/expenses?daily=1&${year}`)).body;
  const today = await t.m.Expense.find({ day: dayOf(), branch: t.cashier.me.branch.id }).lean();
  expect(spent.total).toBe(today.length);
  expect(spent.sum).toBe(today.reduce((s, e) => s + e.amount, 0));
  const lines = (await clerk.get(`/api/reports/sales-lines?${year}`)).body.items;
  expect(lines.every((l) => l.day === dayOf())).toBe(true);
});

test('registers sort by branch and staff names, and edited invoices have their own tab', async () => {
  const names = async (path, pick) => (await t.admin.get(path)).body.items.map(pick);
  const ordered = (list) => list.map((x) => x.toLowerCase()).toSorted();
  for (const [path, pick] of [['/api/payments?limit=200&sort=staff.name', (r) => r.staff.name], ['/api/invoices?limit=200&sort=branch.name', (r) => r.branch.name], ['/api/stock?limit=200&sort=branch.name', (r) => r.branch.name], ['/api/staff?limit=200&sort=role.name', (r) => r.role.name]]) {
    const got = await names(path, pick);
    expect(got.length, path).toBeGreaterThan(3);
    expect(got.map((x) => x.toLowerCase()), path).toEqual(ordered(got));
  }
  const first = (await t.admin.get('/api/invoices?limit=7&sort=-staff.name')).body;
  const second = (await t.admin.get('/api/invoices?limit=7&page=2&sort=-staff.name')).body;
  expect(new Set([...first.items, ...second.items].map((r) => r._id)).size).toBe(Math.min(14, first.total));

  const edited = (await t.admin.get('/api/invoices?limit=200&status=edited')).body;
  expect(edited.total).toBe(await t.m.Invoice.countDocuments({ 'edits.0': { $exists: true }, kind: { $ne: 'estimate' } }));
  expect(Object.values(edited.kinds).reduce((s, k) => s + k.total, 0)).toBe(edited.active.total);
});

test('a price can be changed alone, leaving the cost price as it is', async () => {
  const row = await t.m.Inventory.findOne({ costPrice: { $gt: 1000 } }).lean();
  expect((await t.admin.put('/api/prices').send({ rows: [{ id: String(row._id), sellPrice: 900 }] })).status).toBe(200);
  const now = await t.m.Inventory.findById(row._id).lean();
  expect(now).toMatchObject({ sellPrice: 900, costPrice: row.costPrice, reorderLevel: row.reorderLevel });
  const below = (await t.admin.get('/api/stock?level=below&limit=200')).body;
  expect(below.items.some((r) => r._id === String(row._id))).toBe(true);
  expect(below.total).toBe(below.stats.below);
});
