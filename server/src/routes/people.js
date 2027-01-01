import { Router } from 'express';
import { z } from 'zod';
import { bad, forbidden, notFound } from '../lib/errors.js';
import { can, dayRange, holdsAny, paginate, parse, searchFilter, str, v, isId } from '../lib/http.js';
import { postEntry } from '../lib/ledger.js';
import { codeNumber, peekCode } from '../lib/numbers.js';
import { debitPartner } from '../lib/sales.js';
import { dayOf, monthStart } from '../lib/dates.js';
import { unitOfWork } from '../lib/uow.js';
import { Branch, Customer, LedgerEntry, Payment, Role, Staff } from '../models/index.js';
import { ALL_KEYS, PERMISSIONS } from '../permissions.js';
import { hashPassword, passwordRule } from './auth.js';

export const people = Router();

/* ---------- Customers and partners ---------- */
const customerBody = z.object({
  name: v.name, type: z.enum(['regular', 'partner']).default('regular'), gender: v.text, phone: z.string().trim().max(30).default(''),
  address: v.text, openingBalance: z.number().int().min(-1e13).max(1e13).default(0),
});
const mayUse = (req, type, action) => {
  const key = `${type === 'partner' ? 'partner' : 'customer'}.${action}`;
  if (!req.staff.role.isSuper && !req.staff.role.permissions.includes(key)) throw forbidden();
};

people.get('/customers', async (req, res) => {   // every signed-in role needs the customer picker
  const type = str(req.query.type);
  const filter = { ...searchFilter(req.query.q, ['name', 'phone', 'code']), ...(['regular', 'partner'].includes(type) && { type }) };
  if (req.query.active === 'true') filter.active = true;
  if (req.query.balance === 'negative') filter.balance = { $lt: 0 };
  if (req.query.balance === 'positive') filter.balance = { $gte: 0 };
  res.json(await paginate(Customer, filter, req.query, { sort: { name: 1, _id: 1 }, sortable: ['name', 'phone', 'address', 'balance', 'createdAt'] }));
});
/** Totals for the cards above the customer and partner registers. */
people.get('/customers/summary', async (req, res) => {
  const type = req.query.type === 'partner' ? 'partner' : 'regular';
  if (!holdsAny(req.staff, [`${type === 'partner' ? 'partner' : 'customer'}.list`, `${type === 'partner' ? 'partner' : 'customer'}.create`])) throw forbidden();
  const [rows, opened, next] = await Promise.all([
    Customer.aggregate([{ $match: { type } }, { $group: { _id: { $lt: ['$balance', 0] }, count: { $sum: 1 }, total: { $sum: '$balance' } } }]),
    Customer.countDocuments({ type, createdAt: { $gte: monthStart() } }),
    peekCode(type === 'partner' ? 'PT' : 'C'),
  ]);
  const of = (negative) => { const { count = 0, total = 0 } = rows.find((r) => r._id === negative) ?? {}; return { count, total }; };
  res.json({ negative: of(true), positive: of(false), opened, next });
});
people.get('/customers/:id', async (req, res) => {
  const customer = await Customer.findById(req.params.id).lean();
  if (!customer) throw notFound('Customer not found.');
  res.json(customer);
});
people.post('/customers', async (req, res) => {
  const { openingBalance, ...body } = parse(customerBody, req.body);
  mayUse(req, body.type, 'create');
  const code = await codeNumber(body.type === 'partner' ? 'PT' : 'C');
  const customer = await unitOfWork(async (uow) => {
    const [doc] = await Customer.create([{ ...body, code, createdBy: req.staff._id }], { session: uow.session });
    uow.undo(() => Customer.deleteOne({ _id: doc._id }));
    if (openingBalance) await postEntry(uow, { customer: doc._id, delta: openingBalance, type: 'Opening', ref: code, staff: req.staff._id, branch: req.staff.branch._id, day: dayOf() });
    return doc;
  });
  res.status(201).json(customer);
});
people.put('/customers/:id', async (req, res) => {
  const existing = await Customer.findById(req.params.id);
  if (!existing) throw notFound('Customer not found.');
  mayUse(req, existing.type, 'list');
  const body = parse(customerBody.pick({ name: true, gender: true, phone: true, address: true }).extend({ active: z.boolean().default(true) }), req.body);
  existing.set(body);
  res.json(await existing.save());
});
people.post('/partners/debit', can('own.debit'), async (req, res) => {
  const body = parse(z.object({ customerId: v.id, amount: v.money, description: v.reason }), req.body);
  res.status(201).json(await debitPartner(req.staff, body));
});

people.get('/partners/debits', can('own.debit'), async (req, res) => {
  const base = { type: 'Debit', status: 'active' };
  const filter = { ...base };
  if (str(req.query.q)) filter.$or = [{ customer: { $in: await Customer.distinct('_id', { type: 'partner', ...searchFilter(req.query.q, ['name', 'code']) }) } }, searchFilter(req.query.q, ['ref', 'note'])];
  if (req.query.tab === 'today') filter.day = dayOf();
  const sum = (day) => LedgerEntry.aggregate([{ $match: { ...base, day } }, { $group: { _id: null, n: { $sum: 1 }, total: { $sum: { $multiply: ['$delta', -1] } } } }]).then(([r]) => ({ n: r?.n ?? 0, total: r?.total ?? 0 }));
  const [list, all, today, month, partners] = await Promise.all([
    paginate(LedgerEntry, filter, req.query, { sortable: ['day', 'ref', 'note', 'delta', 'customer.name', 'branch.name', 'staff.name'], populate: [{ path: 'customer', select: 'name code' }, { path: 'branch', select: 'name' }, { path: 'staff', select: 'name' }] }),
    LedgerEntry.countDocuments(base), sum(dayOf()), sum({ $gte: `${dayOf().slice(0, 8)}01` }), Customer.countDocuments({ type: 'partner' }),
  ]);
  res.json({ ...list, all, today, month, partners });
});

const LEDGER_PEOPLE = [{ path: 'staff', select: 'name' }, { path: 'branch', select: 'name' }, { path: 'invoice', select: 'paidAtSale total kind' }];
/** Adds the receipt of each payment, so a statement can link to it. */
async function withReceipts(entries) {
  const receipts = await Payment.find({ number: { $in: entries.filter((e) => e.type === 'Payment').map((e) => e.ref) } }).select('number invoiceNumber').lean();
  const byNumber = new Map(receipts.map((p) => [p.number, p]));
  return entries.map((e) => (byNumber.has(e.ref) ? { ...e, receipt: byNumber.get(e.ref)._id, paidFor: byNumber.get(e.ref).invoiceNumber } : e));
}
/** Every partner's entries for a period in one list. */
people.get('/partners/ledger', can('partner.ledger'), async (req, res) => {
  const partners = await Customer.find({ type: 'partner' }).select('balance').lean();
  const range = dayRange(req.query);
  const filter = { customer: { $in: partners.map((p) => p._id) }, status: 'active', ...(range && { day: range }), ...(isId(req.query.branch) && { branch: req.query.branch }) };
  const entries = await LedgerEntry.find(filter).sort({ _id: 1 }).limit(5000).populate([...LEDGER_PEOPLE, { path: 'customer', select: 'name code' }]).lean();
  res.json({ partners: partners.length, balance: partners.reduce((sum, p) => sum + p.balance, 0), entries: await withReceipts(entries), reversed: [] });
});
people.get('/customers/:id/ledger', can('report.ledger', 'partner.ledger'), async (req, res) => {
  const customer = await Customer.findById(req.params.id).lean();
  if (!customer) throw notFound('Customer not found.');
  mayUseLedger(req, customer.type);
  const range = dayRange(req.query);
  const base = { customer: customer._id, status: 'active' };
  const inRange = range ? { day: range } : {};
  const [entries, cancelled] = await Promise.all([base, { ...base, status: 'cancelled' }].map((filter) => LedgerEntry.find({ ...filter, ...inRange }).sort({ seq: 1 }).limit(5000).populate(LEDGER_PEOPLE).lean()));
  const before = range?.$gte ? await LedgerEntry.findOne({ ...base, day: { $lt: range.$gte } }).sort({ seq: -1 }).lean() : null;
  // Balances are re-run over the active rows, so a cancelled entry in the middle never shows as a gap.
  let running = before ? before.balanceAfter : 0;
  if (entries.length) running = entries[0].balanceBefore;
  const opening = running;
  for (const e of entries) { e.balanceBefore = running; running += e.delta; e.balanceAfter = running; }
  const here = (e) => !isId(req.query.branch) || String(e.branch?._id) === req.query.branch;   // filtered last, so the balances stay whole
  res.json({ customer, opening, closing: running, entries: await withReceipts(entries.filter(here)), reversed: cancelled.filter(here) });
});
function mayUseLedger(req, type) {
  const key = type === 'partner' ? 'partner.ledger' : 'report.ledger';
  if (!req.staff.role.isSuper && !req.staff.role.permissions.includes(key)) throw forbidden();
}

/* ---------- Branches ---------- */
const branchBody = z.object({ name: v.name, head: v.text, state: v.text, address: v.text, open: z.boolean().default(true) });
people.get('/branches', async (req, res) => res.json(await Branch.find().sort({ name: 1 }).lean()));
/** How many people can sign in at each branch. */
people.get('/branches/staff', can('settings.branches'), async (req, res) => {
  const rows = await Staff.aggregate([{ $match: { active: true } }, { $group: { _id: '$branch', n: { $sum: 1 } } }]);
  res.json(Object.fromEntries(rows.map((r) => [r._id, r.n])));
});
people.post('/branches', can('settings.branches'), async (req, res) => res.status(201).json(await Branch.create(parse(branchBody, req.body))));
people.put('/branches/:id', can('settings.branches'), async (req, res) => {
  const body = parse(branchBody, req.body);
  if (!body.open && req.params.id === String(req.staff.branch._id)) throw bad('You cannot close the branch you are signed in to.');
  const branch = await Branch.findByIdAndUpdate(req.params.id, body, { returnDocument: 'after', runValidators: true });
  if (!branch) throw notFound('Branch not found.');
  res.json(branch);
});

/* ---------- Staff and roles ---------- */
const staffBody = z.object({
  name: v.name, username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, 'use 3 to 40 letters, numbers, dots or dashes.'),
  phone: z.string().trim().max(30).default(''), address: v.text, sex: v.text, role: v.id, branch: v.id,
});
/** Nobody can hand out, or take over, more access than they hold themselves. */
async function checkRole(req, roleId) {
  const role = await Role.findById(roleId).lean();
  if (!role) throw bad('Select a role.');
  if (!outranks(req.staff.role, role)) throw forbidden('That role has more access than yours.');
}
const outranks = (mine, other) => mine.isSuper || (!other.isSuper && (mine.isAdmin || !other.isAdmin) && other.permissions.every((k) => mine.permissions.includes(k)));
async function staffTarget(req) {
  const target = isId(req.params.id) && await Staff.findById(req.params.id).populate('role');
  if (!target) throw notFound('Staff member not found.');
  if (!outranks(req.staff.role, target.role)) throw forbidden('That person has more access than you.');
  return target;
}
people.get('/staff', can('staff.manage', 'staff.reset', 'staff.suspend'), async (req, res) => {
  const filter = searchFilter(req.query.q, ['name', 'username', 'code', 'phone']);
  if (['yes', 'no'].includes(req.query.active)) filter.active = req.query.active === 'yes';
  if (isId(req.query.role)) filter.role = req.query.role;
  const admins = await Role.find({ $or: [{ isAdmin: true }, { isSuper: true }] }).distinct('_id');
  const [list, all, active, admin, next, held] = await Promise.all([paginate(Staff, filter, req.query, {
    sort: { name: 1 }, sortable: ['name', 'username', 'phone', 'address', 'active', 'createdAt', 'role.name', 'branch.name'], populate: [{ path: 'role', select: 'name isSuper isAdmin' }, { path: 'branch', select: 'name' }],
  }), Staff.countDocuments(), Staff.countDocuments({ active: true }), Staff.countDocuments({ role: { $in: admins } }), peekCode('S', 3),
  Staff.aggregate([{ $group: { _id: '$role', n: { $sum: 1 } } }, { $lookup: { from: 'roles', localField: '_id', foreignField: '_id', as: 'r' } }, { $project: { n: 1, name: { $first: '$r.name' } } }, { $sort: { name: 1 } }])]);
  res.json({ ...list, counts: { all, active, suspended: all - active, admin }, ranks: held, next });
});
people.post('/staff', can('staff.manage'), async (req, res) => {
  const { password, ...body } = parse(staffBody.extend({ password: passwordRule }), req.body);
  await checkRole(req, body.role);
  if (!await Branch.exists({ _id: body.branch })) throw bad('Select a branch.');
  const staff = await Staff.create({ ...body, code: await codeNumber('S', 3), passwordHash: await hashPassword(password) });
  res.status(201).json({ id: staff._id });
});
people.put('/staff/:id', can('staff.manage'), async (req, res) => {
  const target = await staffTarget(req);
  const body = parse(staffBody, req.body);
  await checkRole(req, body.role);
  if (!await Branch.exists({ _id: body.branch })) throw bad('Select a branch.');
  if (String(target._id) === String(req.staff._id) && body.role !== String(target.role._id)) throw bad('You cannot change your own role.');
  target.set(body);
  await target.save();
  res.json({ ok: true });
});
people.put('/staff/:id/active', can('staff.suspend'), async (req, res) => {
  const target = await staffTarget(req);
  const { active } = parse(z.object({ active: z.boolean() }), req.body);
  if (!active && String(target._id) === String(req.staff._id)) throw bad('You cannot suspend yourself.');
  target.active = active;
  await target.save();
  res.json({ ok: true });
});
people.post('/staff/:id/password', can('staff.reset'), async (req, res) => {
  const target = await staffTarget(req);
  target.passwordHash = await hashPassword(parse(z.object({ password: passwordRule }), req.body).password);
  await target.save();
  res.json({ ok: true });
});

const roleBody = z.object({ name: v.name, isAdmin: z.boolean().default(false), permissions: z.array(z.enum(ALL_KEYS)).min(1, 'tick at least one menu.').max(ALL_KEYS.length) });
const checkGrant = (req, body) => { if (!outranks(req.staff.role, { ...body, isSuper: false })) throw forbidden('You can only grant access that you hold yourself.'); };
/** Why this person may not change a role, or '' when they may. */
function roleLock(req, role) {
  if (role.isSuper) return 'Full access to every menu. It cannot be reduced.';
  if (String(role._id) === String(req.staff.role._id)) return 'This is your own role. Ask another administrator to change it.';
  return outranks(req.staff.role, role) ? '' : 'This role has more access than yours.';
}
people.get('/roles', can('staff.manage', 'staff.roles'), async (req, res) => {
  const [roles, staff] = await Promise.all([
    Role.find().sort({ isSuper: -1, isAdmin: -1, name: 1 }).lean(),
    Staff.find({ active: true }).sort({ name: 1 }).select('name role branch').populate('branch', 'name').lean(),
  ]);
  res.json({ roles: roles.map((r) => ({ ...r, locked: roleLock(req, r) })), permissions: PERMISSIONS, staff });
});
people.post('/roles', can('staff.roles'), async (req, res) => {
  const body = parse(roleBody, req.body);
  checkGrant(req, body);
  res.status(201).json(await Role.create(body));
});
people.put('/roles/:id', can('staff.roles'), async (req, res) => {
  const role = await Role.findById(req.params.id);
  if (!role) throw notFound('Role not found.');
  if (role.isSuper) throw bad('The superadmin role always has full access.');
  if (String(role._id) === String(req.staff.role._id)) throw bad('You cannot change your own role.');
  if (!outranks(req.staff.role, role)) throw forbidden('That role has more access than yours.');
  const body = parse(roleBody, req.body);
  checkGrant(req, body);
  role.set(body);
  res.json(await role.save());
});
