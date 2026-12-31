import { Router } from 'express';
import { hash, verify } from '@node-rs/argon2';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { AppError, bad } from '../lib/errors.js';
import { isAdmin, parse } from '../lib/http.js';
import { Staff } from '../models/index.js';
import { ALL_KEYS, PERMISSIONS } from '../permissions.js';

export const passwordRule = z.string().min(8, 'use at least 8 characters.').max(128);
export const hashPassword = (password) => hash(password);   // Argon2id

const decoy = await hashPassword('no such account');

/** The staff record is read on every request, so suspending someone or changing a role takes effect at once. */
export async function requireStaff(req, res, next) {
  const staff = req.session.staffId && await Staff.findById(req.session.staffId).populate(['role', 'branch']).lean();
  if (!staff || !staff.active || !staff.role || !staff.branch?.open) {
    if (req.session.staffId) req.session.destroy(() => {});
    throw new AppError(401, 'Your session has expired. Please sign in again.');
  }
  req.staff = staff;
  next();
}

const profile = (staff) => {
  const keys = staff.role.isSuper ? ALL_KEYS : staff.role.permissions;
  return {
    id: staff._id, name: staff.name, username: staff.username, role: staff.role.name, isAdmin: isAdmin(staff), isSuper: staff.role.isSuper,
    branch: { id: staff.branch._id, name: staff.branch.name }, menu: PERMISSIONS.filter((p) => keys.includes(p.key)),
  };
};

const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Wait 15 minutes and try again.' },
});

export const auth = Router();

auth.post('/login', loginLimit, async (req, res) => {
  const { username, password } = parse(z.object({ username: z.string().trim().min(1).max(60), password: z.string().min(1).max(128) }), req.body);
  const staff = await Staff.findOne({ username: username.toLowerCase() }).select('+passwordHash').populate(['role', 'branch']).lean();
  // Always verify something, so a wrong username takes as long as a wrong password.
  const ok = await verify(staff?.passwordHash ?? decoy, password);
  if (!ok || !staff || !staff.active) throw new AppError(401, 'Incorrect username or password, or the account is suspended.');
  if (!staff.branch.open) throw new AppError(403, 'Your branch has been closed by the administrator.');
  await new Promise((done, fail) => { req.session.regenerate((e) => (e ? fail(e) : done())); });
  req.session.staffId = String(staff._id);
  res.json(profile(staff));
});

auth.post('/logout', (req, res) => {
  req.session.destroy(() => res.clearCookie('bm.sid').json({ ok: true }));
});

auth.get('/me', requireStaff, (req, res) => res.json(profile(req.staff)));
auth.post('/ping', requireStaff, (req, res) => res.json({ ok: true, idleMs: config.idleMs }));

auth.post('/password', requireStaff, async (req, res) => {
  const body = parse(z.object({ current: z.string().max(128), password: passwordRule }), req.body);
  const staff = await Staff.findById(req.staff._id).select('+passwordHash');
  if (!await verify(staff.passwordHash, body.current)) throw bad('The current password is not correct.');
  staff.passwordHash = await hashPassword(body.password);
  await staff.save();
  res.json({ ok: true });
});
