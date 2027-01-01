import mongoose from 'mongoose';
import { z } from 'zod';
import { AppError, forbidden } from './errors.js';

/** A query value is only ever used as one string, never as an object, so it cannot smuggle in a MongoDB operator. */
export const str = (v, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const isId = (v) => typeof v === 'string' && /^[a-f\d]{24}$/i.test(v);
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every word must appear in at least one of the fields, in any order. */
export function searchFilter(q, fields) {
  const words = str(q).split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length) return {};
  return { $and: words.map((w) => ({ $or: fields.map((f) => ({ [f]: { $regex: escapeRegex(w), $options: 'i' } })) })) };
}

export function dayRange(query) {
  const ok = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  const from = str(query.from);
  const to = str(query.to);
  if (!ok(from) && !ok(to)) return null;
  return { ...(ok(from) && { $gte: from }), ...(ok(to) && { $lte: to }) };
}

/** Turns ?sort=-name into a MongoDB sort, for the listed fields only. */
export function sortFrom(query, allowed = [], fallback = { _id: -1 }) {
  const [, minus, field] = /^(-?)([\w.]+)$/.exec(str(query.sort)) ?? [];
  return allowed.includes(field) ? { [field]: minus ? -1 : 1, _id: -1 } : fallback;
}

export async function paginate(Model, filter, query, { sort = { _id: -1 }, sortable = [], populate = [], select } = {}) {
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 25, 1), 200);
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const [items, total] = await Promise.all([
    Model.find(filter).sort(sortFrom(query, sortable, sort)).skip((page - 1) * limit).limit(limit).populate(populate).select(select ?? '').lean(),
    Model.countDocuments(filter),
  ]);
  return { items, total, page, limit };
}

export const parse = (schema, body) => schema.parse(body ?? {});

export const holdsAny = (staff, keys) => staff.role.isSuper || keys.some((k) => staff.role.permissions.includes(k));
/** At least one of these permissions is needed. */
export const can = (...keys) => (req, res, next) => {
  if (holdsAny(req.staff, keys)) return next();
  throw forbidden();
};
export const adminOnly = (req, res, next) => {
  if (!isAdmin(req.staff)) throw forbidden('Only an administrator can do this.');
  next();
};
export const isAdmin = (staff) => staff.role.isAdmin || staff.role.isSuper;

/** Administrators see every branch (or the one asked for); everyone else sees their own. */
export const branchScope = (req) => {
  if (!isAdmin(req.staff)) return { branch: req.staff.branch._id };
  return isId(req.query.branch) ? { branch: req.query.branch } : {};
};

/** The same scope for an aggregate, which does not turn text into ids by itself. */
export const branchMatch = (req) => toIds(branchScope(req));
export const toIds = (filter) => Object.fromEntries(Object.entries(filter).map(([k, value]) => [k, isId(String(value)) ? new mongoose.Types.ObjectId(String(value)) : value]));
/** One store: the one an administrator asked for, otherwise the signed-in person's own. */
export const storeOf = (req) => branchMatch(req).branch ?? req.staff.branch._id;

const label = (path) => String(path.at(-1) ?? 'entry').replace(/([A-Z])/g, ' $1').replace(/ Id$/, '').toLowerCase();

export function errorHandler(err, req, res, next) {   // eslint-disable-line no-unused-vars
  if (err instanceof AppError) return res.status(err.status).json({ ...err.details, error: err.message });
  if (err instanceof z.ZodError) {
    const issue = err.issues[0];
    return res.status(400).json({ error: `Check the ${label(issue.path)}: ${issue.message}` });
  }
  if (err?.code === 11000) return res.status(409).json({ error: 'A record with the same details already exists.' });
  if (err?.name === 'CastError' || err?.name === 'ValidationError') return res.status(400).json({ error: 'Some of the details are not valid.' });
  if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') return res.status(400).json({ error: 'The request could not be read.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

export const v = {
  id: z.string().regex(/^[a-f\d]{24}$/i, 'please select one.'),
  name: z.string().trim().min(2, 'enter at least 2 characters.').max(120),
  text: z.string().trim().max(500).default(''),
  reason: z.string().trim().min(5, 'enter at least 5 characters.').max(500),
  money: z.number().int().positive('enter an amount above zero.').max(1e13),
  price: z.number().int().min(0).max(1e13),
  qty: z.number().int('use a whole number.').positive('enter a quantity above zero.').max(1e6),
  method: z.enum(['Cash', 'Transfer', 'POS']),
};
