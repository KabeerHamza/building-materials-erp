import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll } from 'vitest';
import { createApp } from '../src/app.js';
import * as m from '../src/models/index.js';
import { DEMO_PASSWORD, seed } from '../src/seed.js';

/** Each test file gets its own seeded database, dropped afterwards, so files can run side by side. */
export function useApp() {
  const ctx = { m };
  beforeAll(async () => {
    const server = process.env.TEST_MONGO_SERVER || 'mongodb://127.0.0.1:27017';
    await mongoose.connect(server, { dbName: `bm_test_${randomUUID().slice(0, 8)}`, serverSelectionTimeoutMS: 5000 });
    await Promise.all(Object.values(mongoose.models).map((x) => x.init()));
    await seed();
    ctx.app = createApp();
    ctx.login = async (username, password = DEMO_PASSWORD) => {
      const agent = request.agent(ctx.app);
      const res = await agent.post('/api/auth/login').send({ username, password });
      if (res.status !== 200) throw new Error(`Login failed: ${res.text}`);
      agent.me = res.body;
      return agent;
    };
    [ctx.admin, ctx.cashier] = await Promise.all([ctx.login('superadmin'), ctx.login('cashier')]);
  });
  afterAll(async () => {
    if (mongoose.connection.name?.startsWith('bm_test_')) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  ctx.stockRow = async (min = 20) => {
    const held = await m.CartLine.distinct('product');
    return m.Inventory.findOne({ branch: ctx.cashier.me.branch.id, quantity: { $gte: min }, product: { $nin: held } }).lean();
  };
  ctx.newCustomer = async (openingBalance = 0, type = 'regular') =>
    (await ctx.admin.post('/api/customers').send({ name: `Test ${randomUUID().slice(0, 6)}`, type, openingBalance })).body;
  ctx.sell = async (agent, customer, row, qty, extra = {}) => {
    const kind = extra.kind ?? customer?.type ?? 'walkin';
    const who = { kind, ...(customer && { customerId: customer._id }) };
    const add = await agent.post('/api/cart').send({ ...who, product: row.product, branch: row.branch, qty, price: row.sellPrice });
    if (add.status !== 201) return add;
    return agent.post('/api/invoices').send({ ...who, ...extra });
  };
  ctx.qty = async (row) => (await m.Inventory.findById(row._id)).quantity;
  ctx.balance = async (c) => (await m.Customer.findById(c._id)).balance;
  return ctx;
}

/** The rules that must hold whatever happened: ledger rows add up to balances, and stock moves to stock. */
export async function booksBalance() {
  const problems = [];
  for (const c of await m.Customer.find().lean()) {
    const rows = await m.LedgerEntry.find({ customer: c._id, status: 'active' }).sort({ seq: 1 }).lean();
    const sum = rows.reduce((t, r) => t + r.delta, 0);
    if (sum !== c.balance) problems.push(`${c.name}: balance ${c.balance}, ledger ${sum}`);
    if ((rows.at(-1)?.seq ?? 0) !== c.lastSeq) problems.push(`${c.name}: lastSeq ${c.lastSeq}`);
  }
  const moved = await m.StockMove.aggregate([{ $group: { _id: { p: '$product', b: '$branch' }, n: { $sum: '$delta' } } }]);
  const byKey = new Map(moved.map((r) => [`${r._id.p}:${r._id.b}`, r.n]));
  for (const s of await m.Inventory.find().lean()) {
    if ((byKey.get(`${s.product}:${s.branch}`) ?? 0) !== s.quantity) problems.push(`stock ${s._id}: ${s.quantity}`);
    if (s.quantity < 0) problems.push(`stock ${s._id} is negative`);
  }
  return problems;
}
