import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import session from 'express-session';
import MongoStore from 'connect-mongo';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { config } from './config.js';
import { forbidden, notFound } from './lib/errors.js';
import { errorHandler } from './lib/http.js';
import { auth, requireStaff } from './routes/auth.js';
import { inventory } from './routes/inventory.js';
import { people } from './routes/people.js';
import { reports } from './routes/reports.js';
import { sales } from './routes/sales.js';

/** The session cookie is SameSite=Strict; this also refuses any change sent from another site's page. */
function sameOrigin(req, res, next) {
  const { origin } = req.headers;
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !origin) return next();
  if (!URL.canParse(origin) || new URL(origin).host !== req.headers.host) throw forbidden('Request refused.');
  next();
}

export function createApp() {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: config.cookieSecure ? [] : null } } }));

  const api = express.Router();
  api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  api.use(sameOrigin, express.json({ limit: '200kb' }));
  api.use(session({
    name: 'bm.sid', secret: config.sessionSecret, resave: false, saveUninitialized: false, rolling: true,
    store: MongoStore.create({ client: mongoose.connection.getClient(), dbName: mongoose.connection.name, collectionName: 'sessions' }),
    cookie: { httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, maxAge: config.idleMs },
  }));
  api.use('/auth', auth);
  api.use(requireStaff, people, inventory, sales, reports);
  api.use(() => { throw notFound(); });
  api.use(errorHandler);
  app.use('/api', api);

  const dist = fileURLToPath(new URL('../../client/dist', import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist, { index: false }));
    app.get('/{*path}', (req, res) => res.sendFile('index.html', { root: dist }));
  }
  return app;
}
