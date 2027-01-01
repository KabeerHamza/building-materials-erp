import { Inventory, StockMove } from '../models/index.js';
import { conflict } from './errors.js';

/** Changes one stock row and records why. Taking stock only succeeds if that many are there at that instant.
 * With `expect`, it also fails if the quantity is no longer the one the person was looking at. */
export async function moveStock({ session, undo }, { product, branch, delta, expect, label = 'This product', ...move }) {
  if (delta === 0) return null;
  const filter = { product, branch };
  if (delta < 0) filter.quantity = { $gte: -delta };
  if (expect !== undefined) filter.quantity = expect;
  const row = await Inventory.findOneAndUpdate(filter, { $inc: { quantity: delta } }, { returnDocument: 'after', session });
  if (!row) {
    const now = await Inventory.findOne({ product, branch }).session(session ?? null);
    if (now && expect !== undefined) throw conflict(`${label}: the quantity changed to ${now.quantity} while you were counting. Nothing was saved.`);
    throw conflict(now ? `${label}: ${-delta} needed, only ${now.quantity} in stock now.` : `${label}: no stock record in that store.`);
  }
  undo(() => Inventory.updateOne({ product, branch }, { $inc: { quantity: -delta } }));
  const [saved] = await StockMove.create([{ ...move, product, branch, delta, quantityAfter: row.quantity }], { session });
  undo(() => StockMove.deleteOne({ _id: saved._id }));
  return row;
}
