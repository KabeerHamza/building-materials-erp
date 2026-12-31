import { Router } from 'express';
import { z } from 'zod';
import { dayOf } from '../lib/dates.js';
import { bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { adminOnly, branchScope, can, dayRange, isAdmin, isId, paginate, parse, searchFilter, str, v } from '../lib/http.js';
import { addExpense, addPayment, cancelInvoice, cartKey, checkout, createDirect, editInvoice, reversePayment } from '../lib/sales.js';
import { CartLine, Expense, Inventory, Invoice, Payment, Product } from '../models/index.js';

export const sales = Router();

const holds = (req, key) => req.staff.role.isSuper || req.staff.role.permissions.includes(key);
const need = (req, ...keys) => { if (!keys.some((k) => holds(req, k))) throw forbidden(); };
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
/** Discards every open cart of this staff member, so products they left behind are free for others. */
sales.delete('/cart', async (req, res) => {
  const { deletedCount } = await CartLine.deleteMany({ staff: req.staff._id });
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
  if (['active', 'cancelled'].includes(req.query.status)) filter.status = req.query.status;
  if (isId(req.query.customer)) filter.customer = req.query.customer;
  const [list, sum] = await Promise.all([
    paginate(Invoice, filter, req.query, { select: '-lines -edits', populate: [{ path: 'staff', select: 'name' }, { path: 'branch', select: 'name' }] }),
    Invoice.aggregate([{ $match: castIds({ ...filter, status: filter.status ?? 'active' }) }, { $group: { _id: null, total: { $sum: '$total' } } }]),
  ]);
  res.json({ ...list, sum: sum[0]?.total ?? 0 });
});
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
sales.get('/payments', can('payment.list', 'payment.daily', 'partner.pay'), async (req, res) => {
  const filter = { ...branchScope(req), ...searchFilter(req.query.q, ['number', 'customerName', 'invoiceNumber']) };
  const range = dayRange(req.query);
  if (range) filter.day = range;
  if (['Cash', 'Transfer', 'POS'].includes(req.query.method)) filter.method = req.query.method;
  if (['regular', 'partner', 'walkin'].includes(req.query.type)) filter.customerType = req.query.type;
  if (!holds(req, 'payment.list') && !holds(req, 'payment.daily')) filter.customerType = 'partner';
  const [list, sums] = await Promise.all([
    paginate(Payment, filter, req.query, { populate: [{ path: 'staff', select: 'name' }, { path: 'branch', select: 'name' }] }),
    Payment.aggregate([{ $match: castIds({ ...filter, status: 'active' }) }, { $group: { _id: '$method', total: { $sum: '$amount' } } }]),
  ]);
  res.json({ ...list, sums: Object.fromEntries(sums.map((s) => [s._id, s.total])) });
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
  const [list, sum] = await Promise.all([
    paginate(Expense, filter, req.query, { populate: [{ path: 'staff', select: 'name' }, { path: 'branch', select: 'name' }] }),
    Expense.aggregate([{ $match: castIds(filter) }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
  ]);
  res.json({ ...list, sum: sum[0]?.total ?? 0 });
});

/** find() converts id strings by itself; aggregate() does not. */
function castIds(filter) {
  return Invoice.find(filter).cast(Invoice, { ...filter });
}
