import { Router } from 'express';
import { z } from 'zod';
import mongoose from 'mongoose';
import { bad, conflict, notFound } from '../lib/errors.js';
import { adminOnly, branchMatch, branchScope, can, dayRange, holdsAny, isAdmin, isId, pageByRef, paginate, parse, searchFilter, sortFrom, storeOf, str, v } from '../lib/http.js';
import { dayOf, monthStart } from '../lib/dates.js';
import { codeNumber, dailyNumber, peekCode } from '../lib/numbers.js';
import { moveStock } from '../lib/stock.js';
import { unitOfWork } from '../lib/uow.js';
import { Branch, Inventory, Product, ProductGroup, Staff, StockMove, StoreGroup } from '../models/index.js';

export const inventory = Router();

const groupBody = z.object({ name: v.name, active: z.boolean().default(true) });
/** With ?totals=1 an administrator also gets what each group's stock in one store cost. */
inventory.get('/product-groups', async (req, res) => {
  const totals = req.query.totals && isAdmin(req.staff);
  const [groups, counts, stock, products] = await Promise.all([
    ProductGroup.find().sort({ name: 1 }).populate('storeGroup', 'name').lean(),
    Product.aggregate([{ $group: { _id: '$group', n: { $sum: 1 } } }]),
    // Joined here rather than with $lookup, which is slow for tens of thousands of rows.
    totals ? Inventory.find({ branch: storeOf(req), quantity: { $gt: 0 } }).select('product quantity costPrice').lean() : [],
    totals ? Product.find().select('group').lean() : [],
  ]);
  const groupOf = new Map(products.map((p) => [String(p._id), String(p.group)]));
  const costs = new Map();
  for (const s of stock) { const g = groupOf.get(String(s.product)); costs.set(g, (costs.get(g) ?? 0) + s.quantity * s.costPrice); }
  const byId = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json(groups.map((g) => ({ ...g, products: byId.get(String(g._id)) ?? 0, ...(totals && { cost: costs.get(String(g._id)) ?? 0 }) })));
});
inventory.post('/product-groups', can('inventory.groups'), async (req, res) => res.status(201).json(await ProductGroup.create(parse(groupBody, req.body))));
inventory.put('/product-groups/:id', can('inventory.groups'), async (req, res) => {
  const group = await ProductGroup.findByIdAndUpdate(req.params.id, parse(groupBody, req.body), { returnDocument: 'after' });
  if (!group) throw notFound('Product group not found.');
  res.json(group);
});

inventory.put('/product-groups/:id/store-group', can('inventory.storegroups'), async (req, res) => {
  const { storeGroup } = parse(z.object({ storeGroup: v.id.nullable() }), req.body);
  if (storeGroup && !await StoreGroup.exists({ _id: storeGroup })) throw notFound('Storekeeper group not found.');
  const group = await ProductGroup.findByIdAndUpdate(req.params.id, { storeGroup }, { returnDocument: 'after' });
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
  const body = parse(storeBody.partial({ groups: true }), req.body);
  const group = await StoreGroup.findByIdAndUpdate(req.params.id, { name: body.name }, { returnDocument: 'after' });
  if (!group) throw notFound('Storekeeper group not found.');
  if (body.groups) await assignGroups(group._id, body.groups);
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
  const tab = str(req.query.tab);
  if (req.query.active === 'true' || tab === 'active') filter.active = true;
  if (tab === 'inactive') filter.active = false;
  if (tab === 'here' || tab === 'never') filter._id = { [tab === 'here' ? '$in' : '$nin']: await Inventory.distinct('product', { branch: storeOf(req) }) };
  const list = await paginate(Product, filter, req.query, { sort: { name: 1, _id: 1 }, sortable: ['name', 'createdAt', 'active', 'group.name'], populate: [{ path: 'group', select: 'name' }] });
  if (req.query.stock) {   // what one store holds of each product, and at what price
    const rows = await Inventory.find({ branch: storeOf(req), product: { $in: list.items.map((p) => p._id) } }).select(`product quantity sellPrice ${isAdmin(req.staff) ? 'costPrice' : ''}`).lean();
    const held = new Map(rows.map((r) => [String(r.product), r]));
    for (const p of list.items) p.stock = held.get(String(p._id)) ?? null;
  }
  res.json(list);
});
inventory.get('/products/summary', can('inventory.products'), async (req, res) => {
  const [all, active, here, groups, added, next] = await Promise.all([
    Product.countDocuments(), Product.countDocuments({ active: true }), Inventory.countDocuments({ branch: req.staff.branch._id }),
    ProductGroup.countDocuments(), Product.countDocuments({ createdAt: { $gte: monthStart() } }), peekCode('PR'),
  ]);
  res.json({ all, active, inactive: all - active, here, never: all - here, groups, added, next });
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

/** The products a stock list covers. `match` picks their stock rows; `filter` picks the products themselves. */
async function stockScope(req) {
  const match = isId(req.query.branch) ? { branch: new mongoose.Types.ObjectId(req.query.branch) } : {};
  const filter = req.query.active === 'all' ? {} : { active: true };
  if (isId(req.query.group)) filter.group = req.query.group;
  const words = str(req.query.q).split(/\s+/).filter(Boolean);
  // A word may also be part of the group's name.
  const all = await Promise.all(words.slice(0, 8).map(async (w) => ({ $or: [searchFilter(w, ['name', 'description', 'code']), { group: { $in: await ProductGroup.distinct('_id', searchFilter(w, ['name'])) } }] })));
  if (all.length) filter.$and = all;
  if (filter.group || all.length) match.product = { $in: await Product.distinct('_id', filter) };
  else if (filter.active) {   // the whole catalogue: naming the few inactive products is much shorter
    const off = await Product.distinct('_id', { active: false });
    if (off.length) match.product = { $nin: off };
  }
  return { match, filter };
}
/** The ids of one page of rows in product order. Only the products on the page are looked at closely, so it stays quick for a large stock. */
async function pageByProduct(match, filter, way, skip, limit) {
  const [products, counts] = await Promise.all([
    Product.find(filter).sort({ name: way, description: way, _id: way }).select('_id').lean(),
    Inventory.aggregate([{ $match: match }, { $group: { _id: '$product', n: { $sum: 1 } } }]),
  ]);
  const rows = new Map(counts.map((c) => [String(c._id), c.n]));
  const wanted = [];
  let passed = 0; let first = 0;
  for (const { _id } of products) {
    const n = rows.get(String(_id)) ?? 0;
    if (n && passed + n > skip) { if (!wanted.length) first = passed; wanted.push(_id); }
    passed += n;
    if (passed >= skip + limit) break;
  }
  return { where: { ...match, product: { $in: wanted } }, order: new Map(wanted.map((id, i) => [String(id), i])), from: skip - first };
}
/** Stock rows with their product, for the pickers, View Stock and the dashboard search. Any role; cost is for admins only. */
inventory.get('/stock', async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 200);
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const skip = (page - 1) * limit;
  const admin = isAdmin(req.staff);
  const { match, filter } = await stockScope(req);
  const isLow = { $and: [{ $gt: ['$quantity', 0] }, { $lte: ['$quantity', '$reorderLevel'] }] };
  const isBelow = { $lt: ['$sellPrice', '$costPrice'] };
  const level = { out: { quantity: 0 }, low: { $expr: isLow }, in: { $expr: { $gt: ['$quantity', '$reorderLevel'] } }, ...(admin && { below: { $expr: isBelow } }) }[req.query.level];
  const one = (cond) => ({ $sum: { $cond: [cond, 1, 0] } });
  const rows = { ...match, ...level };
  const find = (where) => Inventory.find(where).select(`product branch quantity reorderLevel sellPrice ${admin ? 'costPrice' : ''}`)
    .populate([{ path: 'product', select: 'code name description group', populate: { path: 'group', select: 'name' } }, { path: 'branch', select: 'name' }]).lean();
  const list = async () => {
    const sort = sortFrom(req.query, ['product.name', 'branch.name', 'quantity', 'sellPrice', ...(admin ? ['costPrice'] : [])], null);
    if (sort?.['branch.name']) {
      const ids = await pageByRef(Inventory, rows, ['branch.name', sort['branch.name']], skip, limit);
      const order = new Map(ids.map((id, i) => [String(id), i]));
      return (await find({ _id: { $in: ids } })).sort((x, y) => order.get(String(x._id)) - order.get(String(y._id)));
    }
    if (sort && !sort['product.name']) return find(rows).sort(sort).skip(skip).limit(limit);
    const { where, order, from } = await pageByProduct(rows, filter, sort?.['product.name'] ?? 1, skip, limit);
    const at = (r) => order.get(String(r.product._id));
    const name = (r) => r.branch.name;
    return (await find(where)).sort((x, y) => at(x) - at(y) || (name(x) < name(y) ? -1 : name(x) > name(y) ? 1 : 0)).slice(from, from + limit);
  };
  const [items, [stats = { all: 0, low: 0, out: 0 }], total] = await Promise.all([
    list(),
    Inventory.aggregate([{ $match: match }, { $group: {
      _id: null, all: { $sum: 1 }, low: one(isLow), out: one({ $eq: ['$quantity', 0] }),
      ...(admin && { below: one(isBelow), cost: { $sum: { $multiply: ['$quantity', '$costPrice'] } }, worth: { $sum: { $multiply: ['$quantity', '$sellPrice'] } } }),
    } }]),
    level ? Inventory.countDocuments(rows) : null,
  ]);
  res.json({ items: items.map(({ product: { group, ...product }, ...row }) => ({ ...row, product, group })), total: total ?? stats.all, page, limit, stats });
});
inventory.get('/stock/alerts', async (req, res) => {
  const [out, low] = await Promise.all([
    Inventory.countDocuments({ ...branchScope(req), quantity: 0 }),
    Inventory.countDocuments({ ...branchScope(req), quantity: { $gt: 0 }, $expr: { $lte: ['$quantity', '$reorderLevel'] } }),
  ]);
  res.json({ out, low });
});

inventory.get('/supply/summary', can('inventory.supply.batch'), async (req, res) => {
  const match = { ...branchMatch(req), type: 'Supply' };
  const [[month], last, groups] = await Promise.all([
    StockMove.aggregate([{ $match: { ...match, day: { $gte: `${dayOf().slice(0, 8)}01` } } }, { $group: { _id: '$ref', units: { $sum: '$delta' } } }, { $group: { _id: null, batches: { $sum: 1 }, units: { $sum: '$units' } } }]),
    StockMove.findOne(match).sort({ _id: -1 }).populate('branch', 'name').lean(), ProductGroup.countDocuments({ active: true }),
  ]);
  const products = last ? await StockMove.countDocuments({ type: 'Supply', day: last.day, ref: last.ref }) : 0;
  res.json({ batches: month?.batches ?? 0, units: month?.units ?? 0, groups, last: last && { ref: last.ref, day: last.day, branch: last.branch?.name, products } });
});
const supplyLine = z.object({ product: v.id, qty: v.qty, costPrice: v.money, sellPrice: v.money });
const supplyBody = z.object({ branch: v.id, waybill: v.text, lines: z.array(supplyLine).min(1, 'add at least one product.').max(200) });
inventory.post('/supply', can('inventory.supply', 'inventory.supply.batch'), async (req, res) => {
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

/** A stock count: every row is saved, or none is. `was` is the quantity the person saw while counting. */
const countBody = z.object({
  reason: z.string().trim().min(3, 'choose a reason.').max(500),
  rows: z.array(z.object({ id: v.id, was: z.number().int().min(0).max(1e9), counted: z.number().int('use whole numbers.').min(0).max(1e6) })).min(1, 'enter at least one counted quantity.').max(500),
});
inventory.post('/stock/count', can('inventory.adjust'), async (req, res) => {
  const { reason, rows } = parse(countBody, req.body);
  const found = await Inventory.find({ _id: { $in: rows.map((r) => r.id) }, ...(!isAdmin(req.staff) && { branch: req.staff.branch._id }) }).sort({ _id: 1 }).populate('product', 'name description').lean();
  if (found.length !== rows.length) throw notFound('One of the stock records was not found in your branch.');
  const asked = new Map(rows.map((r) => [r.id, r]));
  const moved = found.filter((f) => f.quantity !== asked.get(String(f._id)).was);
  if (moved.length) {
    throw conflict(`${moved.length === 1 ? '1 product was' : `${moved.length} products were`} sold or supplied while you were counting. Nothing was saved. The new figures are shown: check them and save again.`,
      { moved: moved.map((f) => ({ id: f._id, quantity: f.quantity })) });
  }
  await unitOfWork(async (uow) => {
    for (const f of found) {
      const { was, counted } = asked.get(String(f._id));
      await moveStock(uow, { product: f.product._id, branch: f.branch, delta: counted - was, expect: was, label: `${f.product.name} ${f.product.description}`.trim(), type: 'Correction', reason, staff: req.staff._id, day: dayOf() });
    }
  });
  res.json({ updated: found.length });
});

/** A price left out stays as it is. */
inventory.put('/prices', can('inventory.prices', 'inventory.prices.product', 'inventory.prices.audit'), adminOnly, async (req, res) => {
  const { rows } = parse(z.object({ rows: z.array(z.object({ id: v.id, costPrice: v.price.optional(), sellPrice: v.money, reorderLevel: z.number().int().min(0).max(1e6).optional() })).min(1).max(200) }), req.body);
  const result = await Inventory.bulkWrite(rows.map(({ id, ...set }) => ({ updateOne: { filter: { _id: id }, update: { $set: set } } })));
  res.json({ updated: result.modifiedCount });
});

const MOVES = ['Supply', 'Sale', 'Cancelled sale', 'Invoice edit', 'Correction'];
/** The stock ledger and the supply registers. The figures above the table cover every matching row, not one page. */
inventory.get('/stock-moves', can('inventory.ledger', 'inventory.logs', 'inventory.supply'), async (req, res) => {
  const base = branchMatch(req);
  const range = dayRange(req.query);
  if (range) base.day = range;
  for (const key of ['product', 'staff']) if (isId(req.query[key])) base[key] = new mongoose.Types.ObjectId(req.query[key]);
  const supply = req.query.type === 'Supply' || !holdsAny(req.staff, ['inventory.ledger']);
  if (supply) base.type = 'Supply';
  if (str(req.query.q)) {
    const [products, staff] = await Promise.all([Product.distinct('_id', searchFilter(req.query.q, ['name', 'description', 'code'])), Staff.distinct('_id', searchFilter(req.query.q, ['name']))]);
    base.$or = [{ product: { $in: products } }, { staff: { $in: staff } }, searchFilter(req.query.q, ['ref', 'reason'])];
  }
  const filter = !supply && MOVES.includes(req.query.tab) ? { ...base, type: req.query.tab } : base;
  const admin = isAdmin(req.staff);
  const [list, types, [moved], today, staff] = await Promise.all([
    paginate(StockMove, filter, req.query, { select: admin ? '' : '-costPrice', sortable: ['day', 'ref', 'delta', 'type', 'sellPrice', 'product.name', 'branch.name', 'staff.name', ...(admin ? ['costPrice'] : [])],
      populate: [{ path: 'product', select: 'name description code group', populate: { path: 'group', select: 'name' } }, { path: 'branch', select: 'name' }, { path: 'staff', select: 'name' }] }),
    StockMove.aggregate([{ $match: base }, { $group: { _id: '$type', n: { $sum: 1 }, in: { $sum: { $max: ['$delta', 0] } }, out: { $sum: { $min: ['$delta', 0] } }, value: { $sum: { $multiply: ['$delta', { $ifNull: ['$costPrice', 0] }] } } } }]),
    StockMove.aggregate([{ $match: base }, { $group: { _id: '$product' } }, { $count: 'n' }]),
    supply ? StockMove.countDocuments({ ...branchMatch(req), type: 'Supply', day: dayOf() }) : 0,
    supply ? StockMove.distinct('staff', { ...branchMatch(req), type: 'Supply' }).then((ids) => Staff.find({ _id: { $in: ids } }).select('name').sort({ name: 1 }).lean()) : [],
  ]);
  const add = (key) => types.reduce((sum, t) => sum + t[key], 0);
  res.json({ ...list, staff, stats: {
    all: add('n'), in: add('in'), out: -add('out'), products: moved?.n ?? 0, today, types: Object.fromEntries(types.map((t) => [t._id, t.n])), ...(admin && { value: add('value') }),
  } });
});
