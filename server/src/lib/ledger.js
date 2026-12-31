import { Customer, LedgerEntry } from '../models/index.js';
import { conflict, notFound } from './errors.js';

/** Moves a customer's balance by `delta` and writes the matching ledger row with the balance before and after. */
export async function postEntry({ session, undo }, { customer, delta, ...entry }) {
  const updated = await Customer.findOneAndUpdate(
    { _id: customer },
    [{ $set: {
      balance: { $add: ['$balance', delta] },
      ledgerSeq: { $add: ['$ledgerSeq', 1] },
      lastSeq: { $add: ['$ledgerSeq', 1] },
    } }],
    { returnDocument: 'after', session, updatePipeline: true },
  );
  if (!updated) throw notFound('Customer not found.');
  const seq = updated.ledgerSeq;
  undo(async () => {
    const before = await previousSeq(customer, seq);
    await Customer.updateOne({ _id: customer }, { $inc: { balance: -delta } });
    await Customer.updateOne({ _id: customer, lastSeq: seq }, { $set: { lastSeq: before } });
  });
  const [row] = await LedgerEntry.create([{
    ...entry, customer, seq, delta, balanceBefore: updated.balance - delta, balanceAfter: updated.balance,
  }], { session });
  undo(() => LedgerEntry.deleteOne({ _id: row._id }));
  return row;
}

async function previousSeq(customer, seq, session) {
  const row = await LedgerEntry.findOne({ customer, status: 'active', seq: { $lt: seq } }).sort({ seq: -1 }).session(session ?? null);
  return row ? row.seq : 0;
}

/**
 * Takes back `first` and everything after it, but only when all of it belongs together (`belongs`). Undoing an entry
 * that has unrelated entries after it would leave every later balance on the ledger wrong, so that is refused.
 */
export async function unwindFrom({ session, undo }, first, belongs, message) {
  const later = await LedgerEntry.find({ customer: first.customer, status: 'active', seq: { $gt: first.seq } }).sort({ seq: 1 }).session(session ?? null);
  if (!later.every(belongs)) throw conflict(message);
  const entries = [first, ...later];
  const lastSeq = entries.at(-1).seq;
  const sum = entries.reduce((total, e) => total + e.delta, 0);
  const before = await previousSeq(first.customer, first.seq, session);
  const customer = await Customer.findOneAndUpdate(
    { _id: first.customer, lastSeq },
    { $inc: { balance: -sum }, $set: { lastSeq: before } },
    { returnDocument: 'after', session },
  );
  if (!customer) throw conflict(message);
  undo(() => Customer.updateOne({ _id: first.customer }, { $inc: { balance: sum }, $max: { lastSeq } }));
  const ids = entries.map((e) => e._id);
  await LedgerEntry.updateMany({ _id: { $in: ids } }, { $set: { status: 'cancelled' } }, { session });
  undo(() => LedgerEntry.updateMany({ _id: { $in: ids } }, { $set: { status: 'active' } }));
  return { customer, sum };
}
