import mongoose from 'mongoose';
import { config } from './config.js';
import { branches, catalogue, expenses, fullNames, partnerNames, random } from './demo-data.js';
import { addDays, dayOf } from './lib/dates.js';
import * as m from './models/index.js';
import { ALL_KEYS } from './permissions.js';
import { hashPassword } from './routes/auth.js';

export const DEMO_PASSWORD = 'Demo@Build1';
const HISTORY_DAYS = 60;

/** Builds the demo in memory with the same rules the API uses, then inserts it, so every balance and stock figure adds up. */
export async function seed() {
  const rng = random(20270101);
  const id = () => new mongoose.Types.ObjectId();
  const today = dayOf();
  const phone = () => `0800 000 ${String(rng.int(0, 9999)).padStart(4, '0')}`;
  const counters = {};
  const count = (key) => (counters[key] = (counters[key] ?? 0) + 1);
  const number = (prefix, day) => {
    const stamp = day.slice(2).replaceAll('-', '');
    return `${prefix}${stamp}${String(count(`${prefix || 'I'}:${stamp}`)).padStart(3, '0')}`;
  };
  const code = (prefix, width = 4) => `${prefix}${String(count(`code:${prefix}`)).padStart(width, '0')}`;

  const except = (...keys) => ALL_KEYS.filter((k) => !keys.some((x) => k.startsWith(x)));
  const only = (...keys) => ALL_KEYS.filter((k) => keys.some((x) => k.startsWith(x)));
  const roles = [
    { _id: id(), name: 'Superadmin', isSuper: true, isAdmin: true, permissions: [] },
    { _id: id(), name: 'Admin', isAdmin: true, permissions: except('settings.backup') },
    { _id: id(), name: 'Manager', permissions: except('staff', 'settings.b', 'inventory.prices', 'own') },
    { _id: id(), name: 'Cashier', permissions: only('sales', 'estimate', 'payment', 'customer', 'inventory.stock', 'report.ledger', 'expense.office', 'settings.tiles') },
    { _id: id(), name: 'Store Keeper', permissions: only('inventory.supply', 'inventory.logs', 'inventory.stock', 'inventory.ledger', 'inventory.adjust', 'sales.daily') },
  ];
  const branchDocs = branches.map((b) => ({ _id: id(), ...b, open: true }));
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const accounts = [['superadmin', 0, 0], ['admin', 1, 0], ['manager', 2, 1], ['cashier', 3, 0], ['cashier2', 3, 1], ['cashier3', 3, 2], ['store', 4, 0], ['store2', 4, 2]];
  const staffNames = fullNames(accounts.length, rng);
  const staff = accounts.map(([username, r, b], i) => ({
    _id: id(), code: code('S', 3), name: staffNames[i], username, passwordHash, phone: phone(), role: roles[r]._id, branch: branchDocs[b]._id, active: true,
  }));
  const sellers = staff.slice(3, 6);

  const storeGroups = [...new Set(Object.values(catalogue).map((c) => c[0]))].map((name, sort) => ({ _id: id(), name, sort }));
  const groups = []; const products = []; const stock = []; const moves = [];
  const firstDay = addDays(today, -HISTORY_DAYS);
  for (const [groupName, [store, base, names, sizes]] of Object.entries(catalogue)) {
    const group = { _id: id(), name: groupName, storeGroup: storeGroups.find((s) => s.name === store)._id, active: true };
    groups.push(group);
    names.forEach((name) => sizes.forEach((description, size) => {
      const product = { _id: id(), code: code('PR'), name, description, group: group._id, active: true };
      products.push(product);
      const costPrice = Math.round((base * (1 + size * 0.7) * (0.85 + rng.next() * 0.3)) / 50) * 50 * 100;
      const sellPrice = Math.ceil((costPrice * (1.12 + rng.next() * 0.16)) / 5000) * 5000;
      for (const branch of branchDocs) {
        const quantity = rng.int(60, 260);
        stock.push({ _id: id(), product: product._id, branch: branch._id, quantity, reorderLevel: rng.pick([10, 20, 30]), costPrice, sellPrice, meta: { product, group, branch } });
        moves.push({ _id: id(), product: product._id, branch: branch._id, type: 'Supply', delta: quantity, quantityAfter: quantity, ref: number('B', firstDay), costPrice, sellPrice, staff: staff[6]._id, day: firstDay, createdAt: new Date(`${firstDay}T07:00:00Z`) });
      }
    }));
  }

  const account = (name, type) => ({ _id: id(), code: code(type === 'partner' ? 'PT' : 'C'), name, type, phone: phone(), address: `${rng.int(1, 90)} ${rng.pick(['Acacia', 'Maple', 'Jacaranda', 'Willow'])} Street`, active: true, balance: 0, ledgerSeq: 0, lastSeq: 0, createdBy: staff[1]._id });
  const customers = fullNames(60, rng).map((n) => account(n, 'regular'));
  const partners = partnerNames.map((n) => account(n, 'partner'));
  const walkins = fullNames(40, rng);

  const ledger = []; const invoices = []; const payments = []; const spending = [];
  const post = (customer, delta, entry) => {
    const balanceBefore = customer.balance;
    customer.balance += delta;
    customer.ledgerSeq += 1;
    customer.lastSeq = customer.ledgerSeq;
    ledger.push({ _id: id(), customer: customer._id, seq: customer.ledgerSeq, delta, balanceBefore, balanceAfter: customer.balance, status: 'active', ...entry });
    return { balanceBefore, balanceAfter: customer.balance };
  };
  const pay = (customer, name, customerType, amount, common, invoice) => {
    const no = number('P', common.day);
    const method = rng.pick(['Cash', 'Transfer', 'Transfer', 'POS']);
    const balances = customer ? post(customer, amount, { ...common, type: 'Payment', ref: no, invoice: invoice?._id, note: method }) : {};
    payments.push({ _id: id(), number: no, customer: customer?._id, customerName: name, customerType, amount, method, bank: '', invoice: invoice?._id, invoiceNumber: invoice?.number, status: 'active', ...balances, ...common });
  };

  for (let back = HISTORY_DAYS; back >= 0; back -= 1) {
    const day = addDays(today, -back);
    if (new Date(`${day}T12:00:00Z`).getUTCDay() === 0 && back !== 0) continue;   // closed on Sundays
    let minute = 0;
    // Today's records sit in the last half hour, so none of them is in the future.
    const clock = () => (back === 0 ? new Date(Date.now() - 30 * 60000 + (minute += 1) * 60000) : new Date(Date.parse(`${day}T07:30:00Z`) + (minute += rng.int(5, 25)) * 60000));
    for (let i = rng.int(6, 12); i > 0; i -= 1) {
      const seller = rng.pick(sellers);
      const kind = rng.pick(['walkin', 'walkin', 'regular', 'regular', 'regular', 'partner', 'estimate']);
      const createdAt = clock();
      const common = { staff: seller._id, branch: seller.branch, day, createdAt, updatedAt: createdAt };
      const customer = kind === 'regular' ? rng.pick(customers) : kind === 'partner' ? rng.pick(partners) : null;
      const chosen = new Set();
      for (let n = rng.int(1, 5); n > 0; n -= 1) {
        const s = rng.pick(stock);
        if (String(s.branch) === String(seller.branch) && s.quantity > 0) chosen.add(s);
      }
      if (!chosen.size) continue;
      const invoice = { _id: id(), number: number(kind === 'estimate' ? 'E' : '', day), kind, customer: customer?._id, customerName: customer?.name ?? rng.pick(walkins), customerPhone: customer?.phone ?? '', status: 'active', version: 1, edits: [], ...common };
      invoice.lines = [...chosen].map((s) => {
        const qty = Math.min(s.quantity, rng.int(1, s.sellPrice > 3000000 ? 3 : 14));
        if (kind !== 'estimate') {
          s.quantity -= qty;
          moves.push({ _id: id(), product: s.product, branch: s.branch, type: 'Sale', delta: -qty, quantityAfter: s.quantity, ref: invoice.number, ...common });
        }
        const { product, group, branch } = s.meta;
        return { product: product._id, branch: branch._id, group: group._id, name: product.name, description: product.description, branchName: branch.name, qty, price: s.sellPrice, amount: qty * s.sellPrice, costPrice: s.costPrice };
      });
      invoice.total = invoice.lines.reduce((sum, l) => sum + l.amount, 0);
      invoice.paidAtSale = 0;
      invoices.push(invoice);
      if (kind === 'estimate') continue;
      if (customer) Object.assign(invoice, post(customer, -invoice.total, { ...common, type: 'Invoice', ref: invoice.number, invoice: invoice._id }));
      if (kind === 'walkin' || rng.next() < 0.45) {
        invoice.paidAtSale = kind === 'walkin' || rng.next() < 0.6 ? invoice.total : Math.round(invoice.total / 200000) * 100000;
        if (invoice.paidAtSale > 0) pay(customer, invoice.customerName, kind, invoice.paidAtSale, common, invoice);
        if (customer) invoice.balanceAfter = customer.balance;
      }
    }
    for (const customer of [...customers, ...partners]) {
      if (customer.balance < 0 && rng.next() < 0.06) {
        const seller = rng.pick(sellers); const createdAt = clock();
        pay(customer, customer.name, customer.type, Math.max(100000, Math.round((-customer.balance * rng.pick([0.5, 0.75, 1])) / 100000) * 100000), { staff: seller._id, branch: seller.branch, day, createdAt });
      }
    }
    if (rng.next() < 0.5) {
      const [description, payee] = rng.pick(expenses); const seller = rng.pick(sellers);
      spending.push({ _id: id(), number: number('X', day), type: 'office', payee, description, amount: rng.int(30, 450) * 10000, approvedBy: staff[1].name, staff: seller._id, branch: seller.branch, day, createdAt: clock() });
    }
  }

  // Counters go in last run's place, so the app carries on numbering from here.
  await m.Counter.insertMany(Object.entries(counters).map(([_id, n]) => ({ _id, n })));
  const sets = [[m.Role, roles], [m.Branch, branchDocs], [m.Staff, staff], [m.StoreGroup, storeGroups], [m.ProductGroup, groups], [m.Product, products],
    [m.Inventory, stock.map(({ meta, ...s }) => s)], [m.StockMove, moves], [m.Customer, [...customers, ...partners]], [m.LedgerEntry, ledger], [m.Invoice, invoices], [m.Payment, payments], [m.Expense, spending]];
  for (const [Model, docs] of sets) await Model.insertMany(docs, { ordered: false });
  return Object.fromEntries(sets.map(([Model, docs]) => [Model.modelName, docs.length]));
}

if (process.argv[1]?.endsWith('seed.js')) {
  if (config.production) throw new Error('The demo data is not for production.');
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
  const { name } = mongoose.connection;
  if (await m.Staff.estimatedDocumentCount()) {
    if (!process.argv.includes('--reset')) {
      console.error(`Database "${name}" already has data. To erase it and start again: npm run seed -- --reset`);
      process.exit(1);
    }
    await mongoose.connection.dropDatabase();
  }
  await Promise.all(Object.values(mongoose.models).map((x) => x.createCollection().then(() => x.syncIndexes())));
  console.table(await seed());
  console.log(`Database "${name}" is ready. Sign in as superadmin, admin, manager, cashier or store. Password: ${DEMO_PASSWORD}`);
  await mongoose.disconnect();
}
