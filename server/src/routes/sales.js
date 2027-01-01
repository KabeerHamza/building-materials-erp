import { Router } from 'express';
import { z } from 'zod';
import { dayOf } from '../lib/dates.js';
import { bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { adminOnly, branchScope, can, dayRange, holdsAny, isAdmin, isId, paginate, parse, searchFilter, str, v } from '../lib/http.js';
import { addExpense, addPayment, cancelInvoice, cartKey, checkout, createDirect, editInvoice, reversePayment } from '../lib/sales.js';
import { CartLine, Customer, Expense, Inventory, Invoice, Payment, Product } from '../models/index.js';

export const sales = Router();

const holds = (req, ...keys) => holdsAny(req.staff, keys);
const need = (req, ...keys) => { if (!holds(req, ...keys)) throw forbidden(); };
const CREATE = { regular: 'sales.create', walkin: 'sales.walkin', partner: 'partner.invoice', own: 'own.create', estimate: 'estimate.create' };
const VIEW = {
  regular: ['sales.daily', 'report.invoices'], walkin: ['sales.daily', 'report.invoices'], partner: ['partner.daily', 'report.invoices'],
  own: ['own.daily', 'report.invoices'], estimate: ['estimate.daily'],
};

/* ---------- Cart ---------- */
const cartQuery = z.object({ kind: z.enum(['regular', 'walkin', 'partner']), customerId: v.id.optional() })
  .refine((c) => c.kind === 'walkin' || c.customerId, { message: 'select a customer first.', path: ['customer'] });
const readCart = (staff, c) => CartLine.find({ staff: staff._id, cart: cartKey(c.kind, c.customerId), day: dayOf() }).sort({ _id: 1 })
  .populate([{ path: 'product', select: 'name description code' }, { path: 'branch', select: 'name' }]).lean();

sales.get('/cart', async (req, res) => res.json(await readCart(req.staff, parse(cartQuery, req.query))));
/** Sales this staff member started today and has not finished. */
sales.get('/cart/drafts', async (req, res) => {
  const carts = await CartLine.aggregate([
    { $match: { staff: req.staff._id, day: dayOf() } },
    { $group: { _id: '$cart', lines: { $sum: 1 }, total: { $sum: { $multiply: ['$qty', '$price'] } }, at: { $max: '$createdAt' } } }, { $sort: { at: -1 } },
  ]);
  const split = carts.map(({ _id, ...c }) => { const [kind, customerId] = _id.split(':'); return { ...c, id: _id, kind, customerId }; });
  const customers = await Customer.find({ _id: { $in: split.map((c) => c.customerId).filter(Boolean) } }).lean();
  res.json(split.map(({ customerId, ...c }) => ({ ...c, customer: customers.find((x) => String(x._id) === customerId) ?? null })));
});
sales.post('/cart', async (req, res) => {
  const body = parse(z.object({ product: v.id, branch: v.id, qty: v.qty, price: v.money }), req.body);
  const c = parse(cartQuery, req.body);
  need(req, CREATE[c.kind]);
  const day = dayOf();
  const { product, branch } = body;
  await CartLine.deleteMany({ product, branch, day: { $lt: day } });
  const [item, stock] = await Promise.all([Product.findById(product).lean(), Inventory.findOne({ product, branch }).lean()]);
  if (!item?.active) throw bad('This product is deactivated and cannot be sold.');
  if (!stock || stock.quantity < body.qty) throw conflict(`Only ${stock?.quantity ?? 0} of ${item.name} in stock.`);
  try {
    await CartLine.create({ ...body, staff: req.staff._id, cart: cartKey(c.kind, c.customerId), day });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const held = await CartLine.findOne({ product, branch, day }).populate('staff', 'name').lean();
    if (held && String(held.staff._id) !== String(req.staff._id)) throw conflict(`${held.staff.name} has this product in a cart. It is free again once they check out or remove it.`);
    throw conflict(held?.cart === cartKey(c.kind, c.customerId) ? 'This product is already in the cart.' : 'You already have this product in another open cart.');
  }
  res.status(201).json(await readCart(req.staff, c));
});
sales.delete('/cart/:id', async (req, res) => {
  await CartLine.deleteOne({ _id: req.params.id, staff: req.staff._id });
  res.json({ ok: true });
});
/** Empties one cart, or with no kind given every open cart of this staff member, so the products are free for others. */
sales.delete('/cart', async (req, res) => {
  const one = req.query.kind && parse(cartQuery, req.query);
  const { deletedCount } = await CartLine.deleteMany({ staff: req.staff._id, ...(one && { cart: cartKey(one.kind, one.customerId) }) });
  res.json({ removed: deletedCount });
});

/* ---------- Invoices ---------- */
const lines = z.array(z.object({ product: v.id, branch: v.id, qty: v.qty, price: v.money })).min(1, 'add at least one product.').max(200);
const invoiceBody = z.object({
  kind: z.enum(['regular', 'walkin', 'partner', 'own', 'estimate']), customerId: v.id.optional(),
  customerName: z.string().trim().max(100).transform((s) => s || 'Walk-in customer').default('Walk-in customer'), customerPhone: z.string().trim().max(30).default(''),
  payments: z.array(z.object({ method: v.method, amount: v.money, bank: v.text })).max(5).default([]),
  lines: lines.optional(), receivedBy: v.text, note: v.text, staffNote: v.text,
});
sales.post('/invoices', async (req, res) => {
  const body = parse(invoiceBody, req.body);
  need(req, CREATE[body.kind]);
  if (body.kind !== 'walkin' && body.kind !== 'estimate' && !body.customerId) throw bad('Select a customer to continue.');
  const direct = body.kind === 'own' || body.kind === 'estimate';
  res.status(201).json(await (direct ? createDirect(req.staff, { ...body, lines: body.lines ?? [] }) : checkout(req.staff, body)));
});

sales.get('/invoices', async (req, res) => {
  const asked = str(req.query.kind).split(',').filter((k) => VIEW[k]);
  const kinds = (asked.length ? asked : Object.keys(VIEW).filter((k) => k !== 'estimate')).filter((k) => VIEW[k].some((p) => holds(req, p)));
  if (!kinds.length) throw forbidden();
  const filter = { ...branchScope(req), kind: { $in: kinds }, ...searchFilter(req.query.q, ['number', 'customerName']) };
  const range = dayRange(req.query);
  if (range) filter.day = range;
  if (isId(req.query.customer)) filter.customer = req.query.customer;
  const all = { ...filter };
  if (['active', 'cancelled'].includes(req.query.status)) filter.status = req.query.status;
  const [list, sums, expenses] = await Promise.all([
    paginate(Invoice, filter, req.query, { sortable: ['number', 'customerName', 'day', 'total'], select: '-lines -edits', populate: [{ path: 'staff', select: 'name' }, { path: 'branch', select: 'name' }] }),
    Invoice.aggregate([{ $match: castIds(all) }, { $group: { _id: '$status', total: { $sum: '$total' }, count: { $sum: 1 } } }]),
    spent(req, range),
  ]);
  const of = (status) => { const { total = 0, count = 0 } = sums.find((s) => s._id === status) ?? {}; return { total, count }; };
  res.json({ ...list, sum: of(filter.status ?? 'active').total, active: of('active'), cancelled: of('cancelled'), expenses });
});
/** Money spent in the same dates and branches, for the cards above a register. */
async function spent(req, range) {
  const [row] = await Expense.aggregate([{ $match: castIds({ ...branchScope(req), ...(range && { day: range }) }) }, { $group: { _id: null, total: { $sum: '$amount' } } }]);
  return row?.total ?? 0;
}
sales.get('/invoices/:id', async (req, res) => {
  const invoice = await Invoice.findById(req.params.id).populate([
    { path: 'staff', select: 'name' }, { path: 'branch', select: 'name address state' }, { path: 'cancellation.by', select: 'name' }, { path: 'edits.by', select: 'name' },
  ]).lean();
  if (!invoice || (!isAdmin(req.staff) && String(invoice.branch._id) !== String(req.staff.branch._id))) throw notFound('Invoice not found.');
  need(req, CREATE[invoice.kind], ...VIEW[invoice.kind]);
  if (!isAdmin(req.staff)) {
    for (const l of [...invoice.lines, ...invoice.edits.flatMap((e) => e.oldLines)]) delete l.costPrice;
  }
  const payments = await Payment.find({ invoice: invoice._id }).sort({ _id: 1 }).lean();
  res.json({ ...invoice, payments });
});
const reasonBody = z.object({ reason: v.reason });
sales.post('/invoices/:id/cancel', adminOnly, async (req, res) => res.json(await cancelInvoice(req.staff, req.params.id, parse(reasonBody, req.body).reason)));
sales.put('/invoices/:id', adminOnly, async (req, res) => {
  const body = parse(z.object({ version: z.number().int().positive(), lines, reason: v.reason, method: v.method.default('Cash') }), req.body);
  res.json(await editInvoice(req.staff, req.params.id, body));
});

/* ---------- Payments ---------- */
sales.post('/payments', can('payment.create', 'partner.pay'), async (req, res) => {
  const body = parse(z.object({ customerId: v.id, amount: v.money, method: v.method, bank: v.text }), req.body);
  res.status(201).json(await addPayment(req.staff, body, (type) => holds(req, type === 'partner' ? 'partner.pay' : 'payment.create')));
});
const PAYMENT_TYPES = ['regular', 'partner', 'walkin'];
const TAB = { cash: { method: 'Cash', status: 'active' }, bank: { method: { $in: ['Transfer', 'POS'] }, status: 'active' }, reversed: { status: 'reversed' } };
sales.get('/payments', can('payment.list', 'payment.daily', 'payment.create', 'partner.pay'), async (req, res) => {
  // Someone who can only record payments sees today's, of the kind they may record.
  const full = holds(req, 'payment.list', 'payment.daily');
  const open = PAYMENT_TYPES.filter((t) => full || holds(req, t === 'partner' ? 'partner.pay' : 'payment.create'));
  const asked = str(req.query.type).split(',').filter((t) => PAYMENT_TYPES.includes(t));
  const range = full ? dayRange(req.query) : { $gte: dayOf(), $lte: dayOf() };
  const all = { ...branchScope(req), ...(range && { day: range }), customerType: { $in: asked.length ? asked.filter((t) => open.includes(t)) : open } };
  const filter = { ...all, ...searchFilter(req.query.q, ['number', 'customerName', 'invoiceNumber', 'bank']), ...TAB[req.query.tab] };
  const [list, groups, accounts, expenses] = await Promise.all([
    paginate(Payment, filter, req.query, { sortable: ['number', 'customerName', 'amount', 'bank', 'createdAt'], populate: [{ path: 'staff', select: 'name' }, { path: 'branch', select: 'name' }] }),
    Payment.aggregate([{ $match: castIds(all) }, { $group: { _id: { method: '$method', status: '$status' }, total: { $sum: '$amount' }, count: { $sum: 1 } } }]),
    Payment.distinct('customer', { ...all, status: 'active' }),
    spent(req, range),
  ]);
  const active = groups.filter((g) => g._id.status === 'active');
  const count = (rows) => rows.reduce((sum, g) => sum + g.count, 0);
  const cash = count(active.filter((g) => g._id.method === 'Cash'));
  res.json({
    ...list, sums: Object.fromEntries(active.map((g) => [g._id.method, g.total])), expenses, accounts: accounts.filter(Boolean).length,
    counts: { all: count(groups), cash, bank: count(active) - cash, reversed: count(groups) - count(active) },
  });
});
sales.get('/payments/:id', can('payment.list', 'payment.daily', 'payment.create', 'partner.pay'), async (req, res) => {
  const payment = await Payment.findById(req.params.id).populate([{ path: 'staff', select: 'name' }, { path: 'branch', select: 'name address state' }, { path: 'customer', select: 'code phone' }]).lean();
  if (!payment || (!isAdmin(req.staff) && String(payment.branch._id) !== String(req.staff.branch._id))) throw notFound('Payment not found.');
  res.json(payment);
});
sales.post('/payments/:id/reverse', adminOnly, async (req, res) => res.json(await reversePayment(req.staff, req.params.id, parse(reasonBody, req.body).reason)));

/* ---------- Expenses ---------- */
const EXPENSE = { office: 'expense.office', customer: 'expense.customer', partner: 'partner.expense' };
sales.post('/expenses', async (req, res) => {
  const body = parse(z.object({ type: z.enum(['office', 'customer', 'partner']), customerId: v.id.optional(), payee: v.text, amount: v.money, description: v.name, approvedBy: v.text }), req.body);
  need(req, EXPENSE[body.type]);
  if (body.type === 'office' && !body.payee) throw bad('Enter who was paid.');
  if (body.type !== 'office' && !body.customerId) throw bad('Select an account to continue.');
  res.status(201).json(await addExpense(req.staff, body));
});
sales.get('/expenses', async (req, res) => {
  const types = Object.keys(EXPENSE).filter((t) => (holds(req, 'expense.list') || holds(req, EXPENSE[t])) && (!EXPENSE[req.query.type] || t === req.query.type));
  if (!types.length) throw forbidden();
  const filter = { ...branchScope(req), type: { $in: types }, ...searchFilter(req.query.q, ['number', 'payee', 'description']) };
  const range = dayRange(req.query);
  if (range) filter.day = range;
  const day = dayOf();
  const since = (from) => Expense.aggregate([{ $match: castIds({ ...branchScope(req), type: { $in: types }, day: { $gte: from, $lte: day } }) }, { $group: { _id: null, total: { $sum: '$amount' } } }]);
  const [list, sum, today, month] = await Promise.all([
    paginate(Expense, filter, req.query, { sortable: ['number', 'day', 'payee', 'description', 'amount'], populate: [{ path: 'staff', select: 'name' }, { path: 'branch', select: 'name' }] }),
    Expense.aggregate([{ $match: castIds(filter) }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
    since(day), since(`${day.slice(0, 8)}01`),
  ]);
  res.json({ ...list, sum: sum[0]?.total ?? 0, today: today[0]?.total ?? 0, month: month[0]?.total ?? 0 });
});

/** find() converts id strings by itself; aggregate() does not. */
function castIds(filter) {
  return Invoice.find(filter).cast(Invoice, { ...filter });
}
