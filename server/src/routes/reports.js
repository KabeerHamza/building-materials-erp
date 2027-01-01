import { Router } from 'express';
import { dayOf } from '../lib/dates.js';
import { bad, forbidden } from '../lib/errors.js';
import { branchMatch, can, dayRange, holdsAny, isAdmin, searchFilter, sortFrom } from '../lib/http.js';
import * as models from '../models/index.js';

const { Customer, Inventory, Invoice, LedgerEntry, Payment, Product, ProductGroup } = models;
export const reports = Router();
const SALES = ['regular', 'walkin', 'partner'];
/** The daily page alone opens today's sales only. */
const auditRange = (req) => (holdsAny(req.staff, ['audit.summary']) ? needRange(req) : { $gte: dayOf(), $lte: dayOf() });
const needRange = (req) => dayRange(req.query) ?? { $gte: dayOf(), $lte: dayOf() };

reports.get('/dashboard', async (req, res) => {
  if (!isAdmin(req.staff)) return res.json(null);   // today's figures are for administrators
  const day = dayOf();
  const [paid, invoices, customers, products] = await Promise.all([
    Payment.aggregate([{ $match: { day, status: 'active' } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
    Invoice.countDocuments({ day, status: 'active', kind: { $in: SALES } }), Customer.countDocuments(), Product.countDocuments(),
  ]);
  res.json({ payments: paid[0]?.total ?? 0, invoices, customers, products });
});

reports.get('/reports/sales-summary', can('audit.summary', 'audit.daily'), async (req, res) => {
  const match = { ...branchMatch(req), day: auditRange(req), status: 'active', kind: { $in: SALES } };
  const profit = { $multiply: ['$lines.qty', { $subtract: ['$lines.price', '$lines.costPrice'] }] };
  const [result] = await Invoice.aggregate([
    { $match: match },
    { $facet: {
      products: [{ $unwind: '$lines' }, { $group: {
        _id: '$lines.product', name: { $first: '$lines.name' }, description: { $first: '$lines.description' },
        qty: { $sum: '$lines.qty' }, amount: { $sum: '$lines.amount' }, profit: { $sum: profit },
      } }, { $sort: { amount: -1, _id: 1 } }, { $limit: 1000 }],
      sums: [{ $unwind: '$lines' }, { $group: { _id: null, lines: { $sum: 1 }, qty: { $sum: '$lines.qty' }, profit: { $sum: profit }, below: { $sum: { $cond: [{ $lt: ['$lines.price', '$lines.costPrice'] }, 1, 0] } } } }],
      days: [{ $group: { _id: '$day', invoices: { $sum: 1 }, amount: { $sum: '$total' } } }, { $sort: { _id: 1 } }],
      kinds: [{ $group: { _id: '$kind', invoices: { $sum: 1 }, amount: { $sum: '$total' } } }],
    } },
  ]);
  const add = (rows, key) => rows.reduce((sum, r) => sum + r[key], 0);
  const { sums: [{ lines = 0, qty = 0, profit: earned = 0, below = 0 } = {}], ...rest } = result;
  res.json({ ...rest, totals: { invoices: add(result.days, 'invoices'), amount: add(result.days, 'amount'), profit: earned, lines, qty, below } });
});

/** Every line sold, with its profit. Printing asks for the whole list, so the page size may be large. */
reports.get('/reports/sales-lines', can('audit.summary', 'audit.daily'), async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 5000);
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const diff = { $subtract: ['$lines.price', '$lines.costPrice'] };
  const [result] = await Invoice.aggregate([
    { $match: { ...branchMatch(req), day: auditRange(req), status: 'active', kind: { $in: SALES } } },
    { $unwind: '$lines' },
    { $project: { _id: 0, invoice: '$_id', number: 1, day: 1, customerName: 1, staff: 1, name: '$lines.name', description: '$lines.description', branch: '$lines.branchName',
      cost: '$lines.costPrice', price: '$lines.price', qty: '$lines.qty', amount: '$lines.amount', diff, profit: { $multiply: ['$lines.qty', diff] } } },
    { $match: { ...searchFilter(req.query.q, ['number', 'name', 'description', 'customerName', 'branch']), ...(req.query.tab === 'below' && { diff: { $lt: 0 } }) } },
    { $facet: { count: [{ $count: 'n' }], items: [
      { $sort: { ...sortFrom(req.query, ['number', 'name', 'cost', 'price', 'diff', 'qty', 'amount', 'profit'], { number: -1 }), name: 1 } }, { $skip: (page - 1) * limit }, { $limit: limit },
      { $lookup: { from: 'staffs', localField: 'staff', foreignField: '_id', as: 'staff' } }, { $set: { staff: { $first: '$staff.name' } } },
    ] } },
  ], { allowDiskUse: true });
  res.json({ items: result.items, total: result.count[0]?.n ?? 0, page, limit });
});

/** Adds up each product first, then puts the products in their groups here: a database join for every stock row is far slower. */
reports.get('/reports/stock-worth', can('report.worth'), async (req, res) => {
  const [stock, products, groups] = await Promise.all([
    Inventory.aggregate([{ $match: branchMatch(req) }, { $group: { _id: '$product', products: { $sum: 1 }, quantity: { $sum: '$quantity' },
      cost: { $sum: { $multiply: ['$quantity', '$costPrice'] } }, worth: { $sum: { $multiply: ['$quantity', '$sellPrice'] } } } }]),
    Product.find().select('group').lean(), ProductGroup.find().select('name').lean(),
  ]);
  const groupOf = new Map(products.map((p) => [String(p._id), String(p.group)]));
  const rows = new Map(groups.map((g) => [String(g._id), { _id: g._id, name: g.name, products: 0, quantity: 0, cost: 0, worth: 0 }]));
  for (const s of stock) {
    const row = rows.get(groupOf.get(String(s._id)));
    if (row) for (const key of ['products', 'quantity', 'cost', 'worth']) row[key] += s[key];
  }
  res.json([...rows.values()].filter((r) => r.products).sort((a, b) => b.worth - a.worth));
});

/** Customers who had any transaction on the day, with what they were charged, what they paid and the closing balance. */
reports.get('/reports/daily-balances', can('payment.balances'), async (req, res) => {
  const { $gte: day } = needRange(req);
  if (!day) throw bad('Choose a date.');
  res.json(await LedgerEntry.aggregate([
    { $match: { ...branchMatch(req), day, status: 'active' } }, { $sort: { seq: 1 } },
    { $group: { _id: '$customer', opening: { $first: '$balanceBefore' }, closing: { $last: '$balanceAfter' },
      charged: { $sum: { $cond: [{ $lt: ['$delta', 0] }, { $multiply: ['$delta', -1] }, 0] } }, credited: { $sum: { $cond: [{ $gt: ['$delta', 0] }, '$delta', 0] } } } },
    { $lookup: { from: 'customers', localField: '_id', foreignField: '_id', as: 'c' } }, { $unwind: '$c' },
    { $project: { opening: 1, closing: 1, charged: 1, credited: 1, name: '$c.name', code: '$c.code', type: '$c.type' } }, { $sort: { name: 1 } },
  ]));
});

/** The whole database as JSON, one collection at a time so memory stays flat. Password hashes are left out. */
reports.get('/backup', can('settings.backup'), async (req, res) => {
  if (!isAdmin(req.staff)) throw forbidden();
  res.type('json').attachment(`backup-${dayOf()}.json`);
  res.write(`{"takenAt":${JSON.stringify(new Date())}`);
  for (const [name, Model] of Object.entries(models)) {
    res.write(`,${JSON.stringify(name)}:[`);
    let first = true;
    for await (const doc of Model.find().lean().cursor()) {   // passwordHash is select:false on the schema
      res.write((first ? '' : ',') + JSON.stringify(doc));
      first = false;
    }
    res.write(']');
  }
  res.end('}');
});
