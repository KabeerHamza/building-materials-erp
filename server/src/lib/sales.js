import { randomUUID } from 'node:crypto';
import { Branch, CartLine, Customer, Expense, Inventory, Invoice, LedgerEntry, Payment, Product } from '../models/index.js';
import { addDays, dayOf } from './dates.js';
import { bad, conflict, forbidden, notFound } from './errors.js';
import { postEntry, unwindFrom } from './ledger.js';
import { dailyNumber } from './numbers.js';
import { moveStock } from './stock.js';
import { unitOfWork } from './uow.js';

export const EDIT_MAX_AGE_DAYS = 30;
const SALE_KINDS = ['regular', 'walkin', 'partner'];
const byStock = (a, b) => `${a.product}${a.branch}`.localeCompare(`${b.product}${b.branch}`);
const stockKey = (l) => `${l.product}:${l.branch}`;

/** Turns {product, branch, qty, price} into full invoice lines, with names and cost copied in as they are today. */
async function buildLines(items, { mustBeActive = true } = {}) {
  if (!items.length) throw bad('Add at least one product.');
  if (new Set(items.map(stockKey)).size !== items.length) throw bad('The same product and store appears twice.');
  const [products, branches, stock] = await Promise.all([
    Product.find({ _id: { $in: items.map((i) => i.product) } }).lean(),
    Branch.find({ _id: { $in: items.map((i) => i.branch) } }).lean(),
    Inventory.find({ product: { $in: items.map((i) => i.product) } }).lean(),
  ]);
  return items.map((i) => {
    const p = products.find((x) => String(x._id) === String(i.product));
    const b = branches.find((x) => String(x._id) === String(i.branch));
    if (!p || !b) throw bad('A product or store on this invoice no longer exists.');
    if (mustBeActive && !p.active) throw bad(`${p.name} is deactivated and cannot be sold.`);
    const s = stock.find((x) => stockKey(x) === stockKey(i));
    const amount = i.qty * i.price;
    if (!Number.isSafeInteger(amount)) throw bad('That amount is too large.');
    return {
      product: p._id, branch: b._id, group: p.group, name: p.name, description: p.description, branchName: b.name,
      qty: i.qty, price: i.price, amount, costPrice: s?.costPrice ?? 0,
    };
  });
}
const totalOf = (lines) => lines.reduce((sum, l) => sum + l.amount, 0);

async function accountFor(id, type) {
  const customer = await Customer.findById(id);
  if (!customer) throw bad('Select a customer to continue.');
  if (customer.type !== type) throw bad(`Select a ${type} customer.`);
  if (!customer.active) throw bad('This customer account is not active.');
  return customer;
}

async function savePayment(uow, { invoice, customer, name, customerType, amount, method, bank, staff, branch, day }) {
  const number = await dailyNumber('P', day);
  let entry;
  if (customer) {
    entry = await postEntry(uow, { customer, delta: amount, type: 'Payment', ref: number, invoice: invoice?._id, note: method, staff, branch, day });
  }
  const [payment] = await Payment.create([{
    number, customer, customerName: name, customerType, amount, method, bank, invoice: invoice?._id, invoiceNumber: invoice?.number,
    balanceBefore: entry?.balanceBefore, balanceAfter: entry?.balanceAfter, staff, branch, day,
  }], { session: uow.session });
  uow.undo(() => Payment.deleteOne({ _id: payment._id }));
  return payment;
}

/** Turns the staff member's server-side cart into an invoice: stock out, balance and payments updated, or nothing at all. */
export async function checkout(staff, { kind, customerId, customerName, customerPhone, payments = [], receivedBy, note, staffNote }) {
  if (!SALE_KINDS.includes(kind)) throw bad('Unknown kind of sale.');
  const customer = kind === 'walkin' ? null : await accountFor(customerId, kind);
  const day = dayOf();
  const mine = { staff: staff._id, cart: cartKey(kind, customerId), day };
  const claim = randomUUID();
  // Claiming the cart first means a double click cannot invoice it twice.
  await CartLine.updateMany({ ...mine, claim: null }, { $set: { claim } });
  try {
    const cart = await CartLine.find({ claim }).sort({ _id: 1 }).lean();
    if (!cart.length) throw bad('The cart is empty. Add the products again.');
    const lines = await buildLines(cart);
    const total = totalOf(lines);
    const paid = payments.reduce((sum, p) => sum + p.amount, 0);
    if (kind === 'walkin' && paid !== total) throw bad('A walk-in sale must be paid in full: the payments must add up to the total.');
    if (paid > total) throw bad('The payments are more than the invoice total. Record the extra through Add Payment.');

    const number = await dailyNumber('', day);
    const invoice = await unitOfWork(async (uow) => {
      const common = { staff: staff._id, branch: staff.branch._id, day };
      const doc = new Invoice({
        ...common, number, kind, customer: customer?._id, customerName: customer?.name ?? customerName, customerPhone: customer?.phone ?? customerPhone,
        lines, total, paidAtSale: paid, receivedBy, note, staffNote,
      });
      // Always the same order, so two checkouts never wait on each other.
      for (const l of [...lines].sort(byStock)) {
        await moveStock(uow, { product: l.product, branch: l.branch, delta: -l.qty, label: l.name, type: 'Sale', ref: number, staff: staff._id, day });
      }
      if (customer) {
        const entry = await postEntry(uow, { ...common, customer: customer._id, delta: -total, type: 'Invoice', ref: number, invoice: doc._id });
        doc.balanceBefore = entry.balanceBefore;
        doc.balanceAfter = entry.balanceAfter + paid;
      }
      await doc.save({ session: uow.session });
      uow.undo(() => Invoice.deleteOne({ _id: doc._id }));
      for (const p of payments) {
        await savePayment(uow, { ...common, ...p, invoice: doc, customer: customer?._id, name: doc.customerName, customerType: kind });
      }
      return doc;
    });
    await CartLine.deleteMany({ claim });
    return invoice;
  } catch (error) {
    await CartLine.updateMany({ claim }, { $set: { claim: null } });
    throw error;
  }
}

export const cartKey = (kind, customerId) => (kind === 'walkin' ? 'walkin' : `${kind}:${customerId}`);

/** Estimates change nothing. Own invoices are goods taken from a partner: they credit the partner and leave stock alone. */
export async function createDirect(staff, { kind, customerId, customerName, customerPhone, lines: items, note, staffNote, receivedBy }) {
  const day = dayOf();
  const customer = kind === 'own' ? await accountFor(customerId, 'partner') : customerId ? await Customer.findById(customerId) : null;
  const lines = await buildLines(items);
  const number = await dailyNumber(kind === 'own' ? 'M' : 'E', day);
  return unitOfWork(async (uow) => {
    const doc = new Invoice({
      number, kind, customer: customer?._id, customerName: customer?.name ?? customerName, customerPhone: customer?.phone ?? customerPhone,
      lines, total: totalOf(lines), note, staffNote, receivedBy, staff: staff._id, branch: staff.branch._id, day,
    });
    if (kind === 'own') {
      const entry = await postEntry(uow, { customer: customer._id, delta: doc.total, type: 'Own invoice', ref: number, invoice: doc._id, staff: staff._id, branch: doc.branch, day });
      doc.balanceBefore = entry.balanceBefore;
      doc.balanceAfter = entry.balanceAfter;
    }
    await doc.save({ session: uow.session });
    uow.undo(() => Invoice.deleteOne({ _id: doc._id }));
    return doc;
  });
}

/** Same day only. Puts stock back and takes the invoice, its edits and the money taken with it off the ledger. */
export async function cancelInvoice(staff, id, reason) {
  return unitOfWork(async (uow) => {
    const { session, undo } = uow;
    const day = dayOf();
    const invoice = await Invoice.findById(id).session(session ?? null);
    if (!invoice) throw notFound('Invoice not found.');
    if (invoice.kind === 'estimate') throw bad('Estimates are not cancelled: they change no stock or balance.');
    if (invoice.day !== day) throw conflict('Only invoices raised today can be cancelled.');
    const claimed = await Invoice.findOneAndUpdate(
      { _id: id, status: 'active', version: invoice.version },
      { $set: { status: 'cancelled', cancellation: { reason, by: staff._id, at: new Date() } } },
      { returnDocument: 'after', session },
    );
    if (!claimed) throw conflict('This invoice was already cancelled or has just been changed.');
    undo(() => Invoice.updateOne({ _id: id }, { $set: { status: 'active' }, $unset: { cancellation: 1 } }));

    if (invoice.customer) {
      const first = await LedgerEntry.findOne({ invoice: id, type: { $in: ['Invoice', 'Own invoice'] }, status: 'active' }).session(session ?? null);
      if (!first) throw conflict('This invoice has no active ledger entry.');
      await unwindFrom(uow, first, (e) => String(e.invoice) === String(id),
        'The customer has later transactions, so this invoice can no longer be cancelled. Edit it instead.');
    }
    const paid = await Payment.find({ invoice: id, status: 'active' }).session(session ?? null);
    const ids = paid.map((p) => p._id);
    await Payment.updateMany({ _id: { $in: ids } }, { $set: { status: 'reversed', reversal: { reason: `Invoice cancelled: ${reason}`, by: staff._id, at: new Date() } } }, { session });
    undo(() => Payment.updateMany({ _id: { $in: ids } }, { $set: { status: 'active' }, $unset: { reversal: 1 } }));

    if (invoice.kind !== 'own') {
      for (const l of [...invoice.lines].sort(byStock)) {
        await moveStock(uow, { product: l.product, branch: l.branch, delta: l.qty, type: 'Cancelled sale', ref: invoice.number, reason, staff: staff._id, day });
      }
    }
    return claimed;
  });
}

/**
 * Changes the lines of a sale. The original ledger row stays as printed; the difference is a dated Adjustment.
 * For a walk-in there is no account, so the difference is a further payment, or a refund (a negative payment).
 */
export async function editInvoice(staff, id, { version, lines: items, reason, method = 'Cash' }) {
  const current = await Invoice.findById(id);
  if (!current) throw notFound('Invoice not found.');
  const day = dayOf();
  if (!SALE_KINDS.includes(current.kind)) throw bad('Only sales invoices can be edited.');
  if (current.status !== 'active') throw conflict('A cancelled invoice cannot be edited.');
  if (addDays(current.day, EDIT_MAX_AGE_DAYS) < day) throw conflict(`Invoices older than ${EDIT_MAX_AGE_DAYS} days cannot be edited.`);
  const lines = await buildLines(items, { mustBeActive: false });
  const old = new Map(current.lines.map((l) => [stockKey(l), l]));
  // Keep the cost recorded on the day of sale, so past profit does not move with today's cost.
  for (const l of lines) if (old.has(stockKey(l))) l.costPrice = old.get(stockKey(l)).costPrice;
  const total = totalOf(lines);
  const difference = total - current.total;

  return unitOfWork(async (uow) => {
    const { session, undo } = uow;
    const edit = { by: staff._id, at: new Date(), reason, oldTotal: current.total, newTotal: total, oldLines: current.lines };
    const updated = await Invoice.findOneAndUpdate(
      { _id: id, version, status: 'active' },
      { $set: { lines, total }, $inc: { version: 1 }, $push: { edits: edit } },
      { returnDocument: 'after', session, runValidators: true },
    );
    if (!updated) throw conflict('Someone else changed this invoice. Reload it and try again.');
    undo(() => Invoice.updateOne({ _id: id }, { $set: { lines: current.lines, total: current.total, version }, $pop: { edits: 1 } }));

    const change = new Map();
    for (const l of current.lines) change.set(stockKey(l), { product: l.product, branch: l.branch, name: l.name, delta: l.qty });
    for (const l of lines) {
      const c = change.get(stockKey(l)) ?? { product: l.product, branch: l.branch, name: l.name, delta: 0 };
      c.delta -= l.qty;
      change.set(stockKey(l), c);
    }
    for (const c of [...change.values()].sort(byStock)) {
      await moveStock(uow, { product: c.product, branch: c.branch, delta: c.delta, label: c.name, type: 'Invoice edit', ref: current.number, reason, staff: staff._id, day });
    }
    if (difference !== 0) {
      const common = { staff: staff._id, branch: current.branch, day };
      if (current.customer) {
        await postEntry(uow, { ...common, customer: current.customer, delta: -difference, type: 'Adjustment', ref: current.number, invoice: id, note: reason });
      } else {
        await savePayment(uow, { ...common, invoice: current, name: current.customerName, customerType: 'walkin', amount: difference, method, bank: '' });
      }
    }
    return updated;
  });
}

export async function addPayment(staff, { customerId, amount, method, bank }, allowed) {
  const customer = await Customer.findById(customerId);
  if (!customer) throw bad('Select a customer to continue.');
  if (!allowed(customer.type)) throw forbidden();
  return unitOfWork((uow) => savePayment(uow, {
    customer: customer._id, name: customer.name, customerType: customer.type, amount, method, bank, staff: staff._id, branch: staff.branch._id, day: dayOf(),
  }));
}

/** Only payments made through Add Payment, and only while the payment is the customer's latest transaction. */
export async function reversePayment(staff, id, reason) {
  return unitOfWork(async (uow) => {
    const { session, undo } = uow;
    const payment = await Payment.findById(id).session(session ?? null);
    if (!payment) throw notFound('Payment not found.');
    if (payment.invoice) throw conflict('This payment was taken at a sale. Cancel the invoice instead.');
    const updated = await Payment.findOneAndUpdate(
      { _id: id, status: 'active' },
      { $set: { status: 'reversed', reversal: { reason, by: staff._id, at: new Date() } } },
      { returnDocument: 'after', session },
    );
    if (!updated) throw conflict('This payment was already reversed.');
    undo(() => Payment.updateOne({ _id: id }, { $set: { status: 'active' }, $unset: { reversal: 1 } }));
    const entry = await LedgerEntry.findOne({ customer: payment.customer, ref: payment.number, type: 'Payment', status: 'active' }).session(session ?? null);
    if (!entry) throw conflict('This payment has no active ledger entry.');
    await unwindFrom(uow, entry, () => false,
      'This payment is no longer the customer\'s latest transaction, so it cannot be reversed: the balances after it would no longer add up.');
    return updated;
  });
}

/** Office spending, or spending on behalf of a customer or partner (which is taken off their balance). */
export async function addExpense(staff, { type, customerId, payee, amount, description, approvedBy }) {
  const day = dayOf();
  const customer = type === 'office' ? null : await accountFor(customerId, type === 'partner' ? 'partner' : 'regular');
  const number = await dailyNumber('X', day);
  return unitOfWork(async (uow) => {
    const common = { staff: staff._id, branch: staff.branch._id, day };
    if (customer) await postEntry(uow, { ...common, customer: customer._id, delta: -amount, type: 'Expense', ref: number, note: description });
    const [expense] = await Expense.create([{ ...common, number, type, customer: customer?._id, payee: customer?.name ?? payee, amount, description, approvedBy }], { session: uow.session });
    uow.undo(() => Expense.deleteOne({ _id: expense._id }));
    return expense;
  });
}

export async function debitPartner(staff, { customerId, amount, description }) {
  const partner = await accountFor(customerId, 'partner');
  const day = dayOf();
  const number = await dailyNumber('D', day);
  return unitOfWork((uow) => postEntry(uow, { customer: partner._id, delta: -amount, type: 'Debit', ref: number, note: description, staff: staff._id, branch: staff.branch._id, day }));
}
