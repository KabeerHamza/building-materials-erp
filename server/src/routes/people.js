import { Router } from 'express';
import { z } from 'zod';
import { bad, forbidden, notFound } from '../lib/errors.js';
import { can, dayRange, paginate, parse, searchFilter, str, v, isId } from '../lib/http.js';
import { postEntry } from '../lib/ledger.js';
import { codeNumber } from '../lib/numbers.js';
import { debitPartner } from '../lib/sales.js';
import { dayOf } from '../lib/dates.js';
import { unitOfWork } from '../lib/uow.js';
import { Branch, Customer, LedgerEntry, Role, Staff } from '../models/index.js';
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
  if (req.query.owing === 'true') filter.balance = { $lt: 0 };
  res.json(await paginate(Customer, filter, req.query, { sort: { name: 1, _id: 1 } }));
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

people.get('/customers/:id/ledger', can('report.ledger', 'partner.ledger'), async (req, res) => {
  const customer = await Customer.findById(req.params.id).lean();
  if (!customer) throw notFound('Customer not found.');
  mayUseLedger(req, customer.type);
  const range = dayRange(req.query);
  const base = { customer: customer._id, status: 'active' };
  const entries = await LedgerEntry.find({ ...base, ...(range && { day: range }) }).sort({ seq: 1 }).limit(5000).populate('staff', 'name').lean();
  const before = range?.$gte ? await LedgerEntry.findOne({ ...base, day: { $lt: range.$gte } }).sort({ seq: -1 }).lean() : null;
  // Balances are re-run over the active rows, so a cancelled entry in the middle never shows as a gap.
  let running = before ? before.balanceAfter : 0;
  if (entries.length) running = entries[0].balanceBefore;
  const opening = running;
  for (const e of entries) { e.balanceBefore = running; running += e.delta; e.balanceAfter = running; }
  res.json({ customer, opening, closing: running, entries });
});
function mayUseLedger(req, type) {
  const key = type === 'partner' ? 'partner.ledger' : 'report.ledger';
  if (!req.staff.role.isSuper && !req.staff.role.permissions.includes(key)) throw forbidden();
}

/* ---------- Branches ---------- */
const branchBody = z.object({ name: v.name, head: v.text, state: v.text, address: v.text, open: z.boolean().default(true) });
people.get('/branches', async (req, res) => res.json(await Branch.find().sort({ name: 1 }).lean()));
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
people.get('/staff', can('staff.manage'), async (req, res) => {
  res.json(await paginate(Staff, searchFilter(req.query.q, ['name', 'username', 'code']), req.query, {
    sort: { name: 1 }, populate: [{ path: 'role', select: 'name isSuper' }, { path: 'branch', select: 'name' }],
  }));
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
  const body = parse(staffBody.extend({ active: z.boolean() }), req.body);
  await checkRole(req, body.role);
  if (!await Branch.exists({ _id: body.branch })) throw bad('Select a branch.');
  if (String(target._id) === String(req.staff._id) && (!body.active || body.role !== String(target.role._id))) throw bad('You cannot suspend yourself or change your own role.');
  target.set(body);
  await target.save();
  res.json({ ok: true });
});
people.post('/staff/:id/password', can('staff.manage'), async (req, res) => {
  const target = await staffTarget(req);
  target.passwordHash = await hashPassword(parse(z.object({ password: passwordRule }), req.body).password);
  await target.save();
  res.json({ ok: true });
});

const roleBody = z.object({ name: v.name, isAdmin: z.boolean().default(false), permissions: z.array(z.enum(ALL_KEYS)).max(ALL_KEYS.length) });
const checkGrant = (req, body) => { if (!outranks(req.staff.role, { ...body, isSuper: false })) throw forbidden('You can only grant access that you hold yourself.'); };
people.get('/roles', can('staff.manage', 'staff.roles'), async (req, res) => res.json({ roles: await Role.find().sort({ name: 1 }).lean(), permissions: PERMISSIONS }));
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
