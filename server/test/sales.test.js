import { expect, test } from 'vitest';
import { addDays, dayOf } from '../src/lib/dates.js';
import { booksBalance, useApp } from './setup.js';

const t = useApp();
const reason = 'Wrong item picked';

test('demo data adds up', async () => expect(await booksBalance()).toEqual([]));

test('a sale on account takes stock, charges the customer and credits what was paid', async () => {
  const [customer, row] = [await t.newCustomer(50000), await t.stockRow()];
  const total = 3 * row.sellPrice;
  const res = await t.sell(t.cashier, customer, row, 3, { payments: [{ method: 'Cash', amount: 10000 }] });
  expect(res.status).toBe(201);
  expect(res.body).toMatchObject({ total, balanceBefore: 50000, balanceAfter: 60000 - total });
  expect(await t.qty(row)).toBe(row.quantity - 3);
  expect(await t.balance(customer)).toBe(60000 - total);
  expect((await t.cashier.get(`/api/cart?kind=regular&customerId=${customer._id}`)).body).toEqual([]);
});

test('a walk-in must pay in full', async () => {
  const row = await t.stockRow();
  const short = await t.sell(t.cashier, null, row, 2, { payments: [{ method: 'Cash', amount: 100 }] });
  expect(short.status).toBe(400);
  expect(await t.qty(row)).toBe(row.quantity);
  const ok = await t.cashier.post('/api/invoices').send({ kind: 'walkin', customerName: 'Imogen Bramley', payments: [{ method: 'Cash', amount: row.sellPrice }, { method: 'POS', amount: row.sellPrice }] });
  expect(ok.status).toBe(201);
  expect(ok.body.customerName).toBe('Imogen Bramley');
});

test('a product is in one cart at a time, and never sold beyond stock', async () => {
  const [a, b, row] = [await t.newCustomer(), await t.newCustomer(), await t.stockRow()];
  const line = { product: row.product, branch: row.branch, price: row.sellPrice };
  expect((await t.cashier.post('/api/cart').send({ kind: 'regular', customerId: a._id, ...line, qty: row.quantity + 1 })).status).toBe(409);
  expect((await t.cashier.post('/api/cart').send({ kind: 'regular', customerId: a._id, ...line, qty: 1 })).status).toBe(201);
  const blocked = await t.admin.post('/api/cart').send({ kind: 'regular', customerId: b._id, ...line, qty: 1 });
  expect(blocked.status).toBe(409);
  expect(blocked.body.error).toContain(t.cashier.me.name);
  expect((await t.cashier.delete('/api/cart')).body.removed).toBe(1);
  expect((await t.admin.post('/api/cart').send({ kind: 'regular', customerId: b._id, ...line, qty: 1 })).status).toBe(201);
  await t.admin.delete('/api/cart');
});

test('a double click on check out makes one invoice', async () => {
  const [customer, row] = [await t.newCustomer(), await t.stockRow()];
  const who = { kind: 'regular', customerId: customer._id };
  await t.cashier.post('/api/cart').send({ ...who, product: row.product, branch: row.branch, qty: 2, price: row.sellPrice });
  const results = await Promise.all([1, 2, 3].map(() => t.cashier.post('/api/invoices').send(who)));
  expect(results.filter((r) => r.status === 201)).toHaveLength(1);
  expect(await t.qty(row)).toBe(row.quantity - 2);
});

test('if one line is short at checkout, nothing is changed and the cart is kept', async () => {
  const customer = await t.newCustomer();
  const who = { kind: 'regular', customerId: customer._id };
  const rows = [];
  for (let i = 0; i < 3; i += 1) {
    const row = await t.stockRow();
    rows.push(row);
    await t.cashier.post('/api/cart').send({ ...who, product: row.product, branch: row.branch, qty: 5, price: row.sellPrice });
  }
  const last = rows.toSorted((a, b) => `${a.product}`.localeCompare(`${b.product}`)).at(-1);
  await t.admin.post('/api/stock/count').send({ reason: 'Water damage', rows: [{ id: last._id, was: last.quantity, counted: 2 }] });
  const res = await t.cashier.post('/api/invoices').send(who);
  expect(res.status).toBe(409);
  expect(res.body.error).toContain('only 2 in stock');
  for (const row of rows) expect(await t.qty(row)).toBe(row === last ? 2 : row.quantity);
  expect(await t.balance(customer)).toBe(0);
  expect((await t.cashier.get(`/api/cart?kind=regular&customerId=${customer._id}`)).body).toHaveLength(3);
  await t.cashier.delete('/api/cart');
});

test('cancelling puts everything back, including money taken with the sale', async () => {
  const [customer, row] = [await t.newCustomer(7000), await t.stockRow()];
  const { body: invoice } = await t.sell(t.cashier, customer, row, 4, { payments: [{ method: 'Transfer', amount: 5000 }] });
  expect((await t.cashier.post(`/api/invoices/${invoice._id}/cancel`).send({ reason })).status).toBe(403);
  expect((await t.admin.post(`/api/invoices/${invoice._id}/cancel`).send({ reason: 'no' })).status).toBe(400);
  const both = await Promise.all([1, 2].map(() => t.admin.post(`/api/invoices/${invoice._id}/cancel`).send({ reason })));
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await t.qty(row)).toBe(row.quantity);
  expect(await t.balance(customer)).toBe(7000);
  expect(await t.m.Payment.countDocuments({ invoice: invoice._id, status: 'active' })).toBe(0);
});

test('an invoice with later transactions, or from another day, cannot be cancelled', async () => {
  const [customer, row] = [await t.newCustomer(), await t.stockRow()];
  const { body: invoice } = await t.sell(t.cashier, customer, row, 1);
  await t.cashier.post('/api/payments').send({ customerId: customer._id, amount: 500, method: 'Cash' });
  const res = await t.admin.post(`/api/invoices/${invoice._id}/cancel`).send({ reason });
  expect(res.status).toBe(409);
  const kept = await t.m.Invoice.findById(invoice._id).lean();
  expect(kept.status).toBe('active');
  expect(kept.cancellation?.reason).toBeUndefined();
  const old = await t.m.Invoice.findOne({ day: { $lt: dayOf() }, kind: 'walkin' });
  expect((await t.admin.post(`/api/invoices/${old._id}/cancel`).send({ reason })).status).toBe(409);
});

test('editing moves only the difference, and a stale edit is refused', async () => {
  const [customer, row] = [await t.newCustomer(), await t.stockRow()];
  const { body: invoice } = await t.sell(t.cashier, customer, row, 5);
  const edit = (qty, version) => t.admin.put(`/api/invoices/${invoice._id}`).send({ version, reason, lines: [{ product: row.product, branch: row.branch, qty, price: row.sellPrice }] });
  expect((await edit(8, 1)).status).toBe(200);
  expect(await t.qty(row)).toBe(row.quantity - 8);
  expect(await t.balance(customer)).toBe(-8 * row.sellPrice);
  expect((await edit(2, 1)).status).toBe(409);
  expect((await edit(row.quantity + 1, 2)).status).toBe(409);
  expect(await t.qty(row)).toBe(row.quantity - 8);
  expect((await t.m.Invoice.findById(invoice._id)).version).toBe(2);
  expect((await edit(2, 2)).status).toBe(200);
  expect(await t.balance(customer)).toBe(-2 * row.sellPrice);
  expect((await t.admin.post(`/api/invoices/${invoice._id}/cancel`).send({ reason })).status).toBe(200);
  expect(await t.balance(customer)).toBe(0);
  expect(await t.qty(row)).toBe(row.quantity);
});

test('reducing a walk-in invoice records a refund', async () => {
  const row = await t.stockRow();
  const { body: invoice } = await t.sell(t.cashier, null, row, 3, { payments: [{ method: 'Cash', amount: 3 * row.sellPrice }] });
  await t.admin.put(`/api/invoices/${invoice._id}`).send({ version: 1, reason, lines: [{ product: row.product, branch: row.branch, qty: 1, price: row.sellPrice }] });
  const paid = await t.m.Payment.find({ invoice: invoice._id, status: 'active' });
  expect(paid.reduce((sum, p) => sum + p.amount, 0)).toBe(row.sellPrice);
});

test('old invoices are past editing', async () => {
  const old = await t.m.Invoice.findOne({ day: { $lt: addDays(dayOf(), -30) }, kind: 'regular' }).lean();
  const lines = old.lines.map(({ product, branch, qty, price }) => ({ product, branch, qty, price }));
  expect((await t.admin.put(`/api/invoices/${old._id}`).send({ version: 1, reason, lines })).status).toBe(409);
});

test('many payments at once are all counted, and only the latest can be reversed', async () => {
  const customer = await t.newCustomer(-100000);
  const made = await Promise.all(Array.from({ length: 12 }, () => t.cashier.post('/api/payments').send({ customerId: customer._id, amount: 1000, method: 'Cash' })));
  expect(made.every((r) => r.status === 201)).toBe(true);
  expect(new Set(made.map((r) => r.body.number)).size).toBe(12);
  expect(await t.balance(customer)).toBe(-88000);
  const byBalance = made.map((r) => r.body).sort((a, b) => a.balanceAfter - b.balanceAfter);
  expect((await t.admin.post(`/api/payments/${byBalance[0]._id}/reverse`).send({ reason })).status).toBe(409);
  expect((await t.admin.post(`/api/payments/${byBalance.at(-1)._id}/reverse`).send({ reason })).status).toBe(200);
  expect((await t.admin.post(`/api/payments/${byBalance.at(-1)._id}/reverse`).send({ reason })).status).toBe(409);
  expect(await t.balance(customer)).toBe(-89000);
});

test('own invoices credit the partner and leave stock alone; estimates change nothing', async () => {
  const [partner, row] = [await t.newCustomer(0, 'partner'), await t.stockRow()];
  const lines = [{ product: row.product, branch: row.branch, qty: 2, price: 3000 }];
  const own = await t.admin.post('/api/invoices').send({ kind: 'own', customerId: partner._id, lines });
  expect(own.status).toBe(201);
  expect(await t.balance(partner)).toBe(6000);
  const estimate = await t.cashier.post('/api/invoices').send({ kind: 'estimate', customerName: 'Naledi Zulu', lines });
  expect(estimate.body.number).toMatch(/^E/);
  expect(await t.qty(row)).toBe(row.quantity);
  await t.admin.post('/api/partners/debit').send({ customerId: partner._id, amount: 1000, description: 'Damaged goods' });
  await t.admin.post('/api/expenses').send({ type: 'partner', customerId: partner._id, amount: 500, description: 'Transport' });
  expect(await t.balance(partner)).toBe(4500);
});

test('after all of the above the books still balance', async () => expect(await booksBalance()).toEqual([]));
