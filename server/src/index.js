import mongoose from 'mongoose';
import { createApp } from './app.js';
import { config } from './config.js';
import './models/index.js';
import { upgrade } from './upgrade.js';

await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));   // unique indexes must exist before the first sale
await upgrade();
const server = createApp().listen(config.port, () => console.log(`API ready on http://localhost:${config.port}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(async () => { await mongoose.disconnect(); process.exit(0); }));
}
