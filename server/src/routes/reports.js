import { Router } from 'express';
import mongoose from 'mongoose';
import { dayOf } from '../lib/dates.js';
import { bad, forbidden } from '../lib/errors.js';
import { branchScope, can, dayRange, isAdmin } from '../lib/http.js';
import * as models from '../models/index.js';

const { Customer, Inventory, Invoice, LedgerEntry, Payment, Product } = models;
export const reports = Router();
const SALES = ['regular', 'walkin', 'partner'];
const oid = (scope) => (scope.branch ? { branch: new mongoose.Types.ObjectId(String(scope.branch)) } : {});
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

reports.get('/reports/sales-summary', can('audit.summary'), async (req, res) => {
  const match = { ...oid(branchScope(req)), day: needRange(req), status: 'active', kind: { $in: SALES } };
  const profit = { $multiply: ['$lines.qty', { $subtract: ['$lines.price', '$lines.costPrice'] }] };
  const [result] = await Invoice.aggregate([
    { $match: match },
    { $facet: {
      products: [{ $unwind: '$lines' }, { $group: {
        _id: '$lines.product', name: { $first: '$lines.name' }, description: { $first: '$lines.description' },
        qty: { $sum: '$lines.qty' }, amount: { $sum: '$lines.amount' }, profit: { $sum: profit },
      } }, { $sort: { amount: -1, _id: 1 } }],
      days: [{ $group: { _id: '$day', invoices: { $sum: 1 }, amount: { $sum: '$total' } } }, { $sort: { _id: 1 } }],
      kinds: [{ $group: { _id: '$kind', invoices: { $sum: 1 }, amount: { $sum: '$total' } } }],
    } },
  ]);
  const add = (rows, key) => rows.reduce((sum, r) => sum + r[key], 0);
  res.json({ ...result, totals: { invoices: add(result.days, 'invoices'), amount: add(result.days, 'amount'), profit: add(result.products, 'profit') } });
});

reports.get('/reports/stock-worth', can('report.worth'), async (req, res) => {
  res.json(await Inventory.aggregate([
    { $match: oid(branchScope(req)) },
    { $lookup: { from: 'products', localField: 'product', foreignField: '_id', as: 'p' } }, { $unwind: '$p' },
    { $lookup: { from: 'productgroups', localField: 'p.group', foreignField: '_id', as: 'g' } }, { $unwind: '$g' },
    { $group: { _id: '$g._id', name: { $first: '$g.name' }, products: { $sum: 1 }, quantity: { $sum: '$quantity' },
      cost: { $sum: { $multiply: ['$quantity', '$costPrice'] } }, worth: { $sum: { $multiply: ['$quantity', '$sellPrice'] } } } },
    { $sort: { worth: -1, _id: 1 } },
  ]));
});

/** Customers who had any transaction on the day, with what they were charged, what they paid and the closing balance. */
reports.get('/reports/daily-balances', can('payment.balances'), async (req, res) => {
  const { $gte: day } = needRange(req);
  if (!day) throw bad('Choose a date.');
  res.json(await LedgerEntry.aggregate([
    { $match: { ...oid(branchScope(req)), day, status: 'active' } }, { $sort: { seq: 1 } },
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
