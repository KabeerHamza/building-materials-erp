import { Router } from 'express';
import { z } from 'zod';
import mongoose from 'mongoose';
import { bad, notFound } from '../lib/errors.js';
import { adminOnly, branchScope, can, dayRange, isAdmin, isId, paginate, parse, searchFilter, sortFrom, v } from '../lib/http.js';
import { dayOf } from '../lib/dates.js';
import { codeNumber, dailyNumber } from '../lib/numbers.js';
import { moveStock } from '../lib/stock.js';
import { unitOfWork } from '../lib/uow.js';
import { Branch, Inventory, Product, ProductGroup, StockMove, StoreGroup } from '../models/index.js';

export const inventory = Router();

const groupBody = z.object({ name: v.name, active: z.boolean().default(true) });
inventory.get('/product-groups', async (req, res) => {
  const [groups, counts] = await Promise.all([
    ProductGroup.find().sort({ name: 1 }).populate('storeGroup', 'name').lean(),
    Product.aggregate([{ $group: { _id: '$group', n: { $sum: 1 } } }]),
  ]);
  const byId = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json(groups.map((g) => ({ ...g, products: byId.get(String(g._id)) ?? 0 })));
});
inventory.post('/product-groups', can('inventory.groups'), async (req, res) => res.status(201).json(await ProductGroup.create(parse(groupBody, req.body))));
inventory.put('/product-groups/:id', can('inventory.groups'), async (req, res) => {
  const group = await ProductGroup.findByIdAndUpdate(req.params.id, parse(groupBody, req.body), { returnDocument: 'after' });
  if (!group) throw notFound('Product group not found.');
  res.json(group);
});

/* Storekeeper groups: which product groups each storekeeper hands out. */
const storeBody = z.object({ name: v.name, groups: z.array(v.id).max(500) });
inventory.get('/store-groups', async (req, res) => res.json(await StoreGroup.find().sort({ sort: 1, name: 1 }).lean()));
async function assignGroups(id, groups) {
  await ProductGroup.updateMany({ storeGroup: id, _id: { $nin: groups } }, { $set: { storeGroup: null } });
  await ProductGroup.updateMany({ _id: { $in: groups } }, { $set: { storeGroup: id } });
}
inventory.post('/store-groups', can('inventory.storegroups'), async (req, res) => {
  const body = parse(storeBody, req.body);
  const group = await StoreGroup.create({ name: body.name, sort: await StoreGroup.countDocuments() });
  await assignGroups(group._id, body.groups);
  res.status(201).json(group);
});
inventory.put('/store-groups/:id', can('inventory.storegroups'), async (req, res) => {
  const body = parse(storeBody, req.body);
  const group = await StoreGroup.findByIdAndUpdate(req.params.id, { name: body.name }, { returnDocument: 'after' });
  if (!group) throw notFound('Storekeeper group not found.');
  await assignGroups(group._id, body.groups);
  res.json(group);
});
inventory.delete('/store-groups/:id', can('inventory.storegroups'), async (req, res) => {
  if (!isId(req.params.id)) throw notFound();
  await ProductGroup.updateMany({ storeGroup: req.params.id }, { $set: { storeGroup: null } });
  await StoreGroup.deleteOne({ _id: req.params.id });
  res.json({ ok: true });
});

/* Products */
const productBody = z.object({ name: v.name, description: v.text, group: v.id, active: z.boolean().default(true) });
inventory.get('/products', async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ['name', 'description', 'code']) };
  if (isId(req.query.group)) filter.group = req.query.group;
  if (req.query.active === 'true') filter.active = true;
  res.json(await paginate(Product, filter, req.query, { sort: { name: 1, _id: 1 }, populate: [{ path: 'group', select: 'name' }] }));
});
inventory.post('/products', can('inventory.products'), async (req, res) => {
  const body = parse(productBody, req.body);
  if (!await ProductGroup.exists({ _id: body.group })) throw bad('Select a product group.');
  res.status(201).json(await Product.create({ ...body, code: await codeNumber('PR') }));
});
inventory.put('/products/:id', can('inventory.products'), async (req, res) => {
  const product = await Product.findByIdAndUpdate(req.params.id, parse(productBody, req.body), { returnDocument: 'after' });
  if (!product) throw notFound('Product not found.');
  res.json(product);
});

/** Stock rows with their product, for the pickers, View Stock and the dashboard search. Any role; cost is for admins only. */
inventory.get('/stock', async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 200);
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const match = {};
  if (isId(req.query.branch)) match.branch = new mongoose.Types.ObjectId(req.query.branch);
  const isLow = { $and: [{ $gt: ['$quantity', 0] }, { $lte: ['$quantity', '$reorderLevel'] }] };
  const level = { out: { quantity: 0 }, low: { $expr: isLow }, in: { $expr: { $gt: ['$quantity', '$reorderLevel'] } } }[req.query.level] ?? {};
  const one = (cond) => ({ $sum: { $cond: [cond, 1, 0] } });
  const after = { ...searchFilter(req.query.q, ['product.name', 'product.description', 'product.code', 'group.name']) };
  if (req.query.active !== 'all') after['product.active'] = true;
  if (isId(req.query.group)) after['product.group'] = new mongoose.Types.ObjectId(req.query.group);
  const [result] = await Inventory.aggregate([
    { $match: match },
    { $lookup: { from: 'products', localField: 'product', foreignField: '_id', as: 'product' } }, { $unwind: '$product' },
    { $lookup: { from: 'productgroups', localField: 'product.group', foreignField: '_id', as: 'group' } }, { $unwind: '$group' },
    { $match: after },
    { $lookup: { from: 'branches', localField: 'branch', foreignField: '_id', as: 'branch' } }, { $unwind: '$branch' },
    { $facet: { items: [{ $match: level }, { $sort: sortFrom(req.query, ['product.name', 'quantity', 'sellPrice', ...(isAdmin(req.staff) ? ['costPrice'] : [])], { 'product.name': 1, 'product.description': 1, 'branch.name': 1, _id: 1 }) }, { $skip: (page - 1) * limit }, { $limit: limit }, { $project: {
      product: { _id: 1, code: 1, name: 1, description: 1 }, group: { _id: 1, name: 1 }, branch: { _id: 1, name: 1 },
      quantity: 1, reorderLevel: 1, sellPrice: 1, ...(isAdmin(req.staff) && { costPrice: 1 }),
    } }], count: [{ $match: level }, { $count: 'n' }], stats: [{ $group: {
      _id: null, all: { $sum: 1 }, low: one(isLow), out: one({ $eq: ['$quantity', 0] }),
      ...(isAdmin(req.staff) && { cost: { $sum: { $multiply: ['$quantity', '$costPrice'] } }, worth: { $sum: { $multiply: ['$quantity', '$sellPrice'] } } }),
    } }] } },
  ]);
  res.json({ items: result.items, total: result.count[0]?.n ?? 0, page, limit, stats: result.stats[0] ?? { all: 0, low: 0, out: 0 } });
});
inventory.get('/stock/alerts', async (req, res) => {
  const [out, low] = await Promise.all([
    Inventory.countDocuments({ ...branchScope(req), quantity: 0 }),
    Inventory.countDocuments({ ...branchScope(req), quantity: { $gt: 0 }, $expr: { $lte: ['$quantity', '$reorderLevel'] } }),
  ]);
  res.json({ out, low });
});

const supplyLine = z.object({ product: v.id, qty: v.qty, costPrice: v.money, sellPrice: v.money });
const supplyBody = z.object({ branch: v.id, waybill: v.text, lines: z.array(supplyLine).min(1, 'add at least one product.').max(200) });
inventory.post('/supply', can('inventory.supply'), async (req, res) => {
  const body = parse(supplyBody, req.body);
  if (!isAdmin(req.staff) && body.branch !== String(req.staff.branch._id)) throw bad('You can only add supply to your own branch.');
  if (!await Branch.exists({ _id: body.branch })) throw bad('Select a branch.');
  if (new Set(body.lines.map((l) => l.product)).size !== body.lines.length) throw bad('The same product appears twice.');
  const active = await Product.find({ _id: { $in: body.lines.map((l) => l.product) }, active: true }).lean();
  if (active.length !== body.lines.length) throw bad('One of the products is deactivated. Switch it on before adding supply.');
  // Create missing stock rows first, so the supply itself is a plain update.
  await Promise.all(body.lines.map((l) => Inventory.updateOne({ product: l.product, branch: body.branch }, { $setOnInsert: { quantity: 0, reorderLevel: 10, costPrice: l.costPrice, sellPrice: l.sellPrice } }, { upsert: true })));
  const batch = await dailyNumber('B');
  await unitOfWork(async (uow) => {
    for (const l of [...body.lines].sort((a, b) => a.product.localeCompare(b.product))) {
      const where = { product: l.product, branch: body.branch };
      const old = await Inventory.findOneAndUpdate(where, { $set: { costPrice: l.costPrice, sellPrice: l.sellPrice } }, { session: uow.session });
      uow.undo(() => Inventory.updateOne(where, { $set: { costPrice: old.costPrice, sellPrice: old.sellPrice } }));
      await moveStock(uow, { ...where, delta: l.qty, type: 'Supply', ref: batch, reason: body.waybill, costPrice: l.costPrice, sellPrice: l.sellPrice, staff: req.staff._id, day: dayOf() });
    }
  });
  res.status(201).json({ batch, lines: body.lines.length });
});

inventory.post('/stock/:id/adjust', can('inventory.adjust'), async (req, res) => {
  const body = parse(z.object({ delta: z.number().int().min(-1e6).max(1e6).refine((n) => n !== 0, 'enter how many to add or remove.'), reason: v.reason }), req.body);
  const row = await Inventory.findOne({ _id: req.params.id, ...(isAdmin(req.staff) ? {} : { branch: req.staff.branch._id }) }).populate('product', 'name');
  if (!row) throw notFound('Stock record not found in your branch.');
  const updated = await unitOfWork((uow) => moveStock(uow, { product: row.product._id, branch: row.branch, delta: body.delta, label: row.product.name, type: 'Correction', reason: body.reason, staff: req.staff._id, day: dayOf() }));
  res.json({ quantity: updated.quantity });
});

inventory.put('/prices', can('inventory.prices'), adminOnly, async (req, res) => {
  const { rows } = parse(z.object({ rows: z.array(z.object({ id: v.id, costPrice: v.price, sellPrice: v.money, reorderLevel: z.number().int().min(0).max(1e6) })).min(1).max(200) }), req.body);
  const result = await Inventory.bulkWrite(rows.map(({ id, ...set }) => ({ updateOne: { filter: { _id: id }, update: { $set: set } } })));
  res.json({ updated: result.modifiedCount });
});

inventory.get('/stock-moves', can('inventory.ledger', 'inventory.logs'), async (req, res) => {
  const filter = { ...branchScope(req) };
  const range = dayRange(req.query);
  if (range) filter.day = range;
  if (isId(req.query.product)) filter.product = req.query.product;
  const seesAll = req.staff.role.isSuper || req.staff.role.permissions.includes('inventory.ledger');
  if (req.query.type === 'Supply' || !seesAll) filter.type = 'Supply';
  res.json(await paginate(StockMove, filter, req.query, { select: isAdmin(req.staff) ? '' : '-costPrice',
    populate: [{ path: 'product', select: 'name description code' }, { path: 'branch', select: 'name' }, { path: 'staff', select: 'name' }] }));
});
