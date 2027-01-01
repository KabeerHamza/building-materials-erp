import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const ref = (name, required = true) => ({ type: Schema.Types.ObjectId, ref: name, required });
const text = (required = false) => ({ type: String, trim: true, required, default: required ? undefined : '' });
/** Money is a whole number of kobo, so sums are always exact. */
const money = { type: Number, required: true, validate: { validator: Number.isSafeInteger, message: 'Amounts are whole kobo.' } };
const count = { type: Number, required: true, validate: { validator: Number.isSafeInteger, message: 'Quantities are whole numbers.' } };
const day = { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ };
const stamped = { timestamps: true };

export const Counter = model('Counter', new Schema({ _id: String, n: { type: Number, default: 0 } }));

export const Branch = model('Branch', new Schema({
  name: { ...text(true), unique: true }, head: text(), state: text(), address: text(),
  open: { type: Boolean, default: true },
}, stamped));

export const Role = model('Role', new Schema({
  name: { ...text(true), unique: true },
  permissions: [String],
  isAdmin: { type: Boolean, default: false },   // may cancel, edit and reverse, and sees every branch
  isSuper: { type: Boolean, default: false },   // holds every permission
}, stamped));

export const Staff = model('Staff', new Schema({
  code: { ...text(true), unique: true }, name: text(true),
  username: { ...text(true), lowercase: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  phone: text(), address: text(), sex: text(),
  role: ref('Role'), branch: ref('Branch'),
  active: { type: Boolean, default: true },
}, stamped));

/**
 * balance > 0: the business holds the customer's money. balance < 0: the customer owes.
 * ledgerSeq numbers the ledger entries; lastSeq is the newest entry that is still active.
 */
export const Customer = model('Customer', new Schema({
  code: { ...text(true), unique: true }, name: { ...text(true), index: true },
  type: { type: String, enum: ['regular', 'partner'], default: 'regular', index: true },
  gender: text(), phone: text(), address: text(),
  active: { type: Boolean, default: true },
  balance: { ...money, default: 0 },
  ledgerSeq: { type: Number, default: 0 }, lastSeq: { type: Number, default: 0 },
  createdBy: ref('Staff', false),
}, stamped));

export const LedgerEntry = model('LedgerEntry', new Schema({
  customer: ref('Customer'), seq: { type: Number, required: true },
  type: { type: String, enum: ['Opening', 'Invoice', 'Own invoice', 'Payment', 'Adjustment', 'Expense', 'Debit'], required: true },
  ref: text(true), invoice: ref('Invoice', false), note: text(),
  delta: money, balanceBefore: money, balanceAfter: money,
  status: { type: String, enum: ['active', 'cancelled'], default: 'active' },
  staff: ref('Staff'), branch: ref('Branch'), day,
}, stamped).index({ customer: 1, seq: 1 }, { unique: true }).index({ day: 1, customer: 1 }).index({ type: 1, day: 1 }));

export const StoreGroup = model('StoreGroup', new Schema({ name: { ...text(true), unique: true }, sort: { type: Number, default: 0 } }, stamped));

export const ProductGroup = model('ProductGroup', new Schema({
  name: { ...text(true), unique: true }, storeGroup: { ...ref('StoreGroup', false), default: null },
  active: { type: Boolean, default: true },
}, stamped));

export const Product = model('Product', new Schema({
  code: { ...text(true), unique: true }, name: text(true), description: text(),
  group: ref('ProductGroup'), active: { type: Boolean, default: true },
}, stamped).index({ name: 1, description: 1, group: 1 }, { unique: true }));

export const Inventory = model('Inventory', new Schema({
  product: ref('Product'), branch: ref('Branch'),
  quantity: { ...count, default: 0, min: 0 }, reorderLevel: { ...count, default: 10 },
  costPrice: { ...money, default: 0 }, sellPrice: { ...money, default: 0 },
}, stamped).index({ product: 1, branch: 1 }, { unique: true }));

/** One row for every change of stock, whatever caused it. */
export const StockMove = model('StockMove', new Schema({
  product: ref('Product'), branch: ref('Branch'),
  type: { type: String, enum: ['Supply', 'Sale', 'Cancelled sale', 'Invoice edit', 'Correction'], required: true },
  delta: count, quantityAfter: count,
  ref: text(), reason: text(), costPrice: Number, sellPrice: Number,
  staff: ref('Staff'), day,
}, stamped).index({ product: 1, _id: -1 }).index({ type: 1, day: 1 }).index({ day: 1 }));

/** Unfinished sales. The unique index means a product in a store is in one cart at a time. */
export const CartLine = model('CartLine', new Schema({
  staff: ref('Staff'), cart: text(true), product: ref('Product'), branch: ref('Branch'),
  qty: count, price: money, claim: { type: String, default: null }, day,
}, stamped).index({ product: 1, branch: 1, day: 1 }, { unique: true }).index({ staff: 1, cart: 1 }));

const line = new Schema({
  product: ref('Product'), branch: ref('Branch'), group: ref('ProductGroup', false),
  name: text(true), description: text(), branchName: text(),
  qty: count, price: money, amount: money, costPrice: { type: Number, default: 0 },
}, { _id: false });

export const Invoice = model('Invoice', new Schema({
  number: { ...text(true), unique: true },
  kind: { type: String, enum: ['regular', 'walkin', 'partner', 'own', 'estimate'], required: true },
  customer: ref('Customer', false), customerName: text(true), customerPhone: text(),
  lines: { type: [line], required: true }, total: money, paidAtSale: { ...money, default: 0 },
  balanceBefore: Number, balanceAfter: Number,
  receivedBy: text(), note: text(), staffNote: text(),
  status: { type: String, enum: ['active', 'cancelled'], default: 'active' },
  cancellation: { reason: String, by: ref('Staff', false), at: Date },
  version: { type: Number, default: 1 },
  edits: [{ _id: false, by: ref('Staff', false), at: Date, reason: String, oldTotal: Number, newTotal: Number, oldLines: [line] }],
  staff: ref('Staff'), branch: ref('Branch'), day,
}, stamped).index({ kind: 1, day: -1 }).index({ customer: 1, day: -1 }).index({ day: 1, status: 1 }));

export const Payment = model('Payment', new Schema({
  number: { ...text(true), unique: true },
  customer: ref('Customer', false), customerName: text(true), customerType: { type: String, enum: ['regular', 'partner', 'walkin'], required: true },
  amount: money, method: { type: String, enum: ['Cash', 'Transfer', 'POS'], required: true }, bank: text(),
  invoice: ref('Invoice', false), invoiceNumber: text(),
  balanceBefore: Number, balanceAfter: Number,
  status: { type: String, enum: ['active', 'reversed'], default: 'active' },
  reversal: { reason: String, by: ref('Staff', false), at: Date },
  staff: ref('Staff'), branch: ref('Branch'), day,
}, stamped).index({ day: -1, status: 1 }).index({ customer: 1, day: -1 }).index({ invoice: 1 }));

export const Expense = model('Expense', new Schema({
  number: { ...text(true), unique: true },
  type: { type: String, enum: ['office', 'customer', 'partner'], required: true },
  payee: text(true), customer: ref('Customer', false), amount: money, description: text(true), approvedBy: text(),
  staff: ref('Staff'), branch: ref('Branch'), day,
}, stamped).index({ day: -1 }));
