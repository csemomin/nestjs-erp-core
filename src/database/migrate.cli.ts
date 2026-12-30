import { migrate } from './migrate.js';

const ownerUrl = process.env.DATABASE_OWNER_URL;
const appPassword = process.env.APP_DB_PASSWORD;
const workerPassword = process.env.WORKER_DB_PASSWORD;
if (!ownerUrl || !appPassword || !workerPassword) {
  throw new Error('DATABASE_OWNER_URL, APP_DB_PASSWORD and WORKER_DB_PASSWORD are required');
}

const applied = await migrate(ownerUrl, { erp_app: appPassword, erp_worker: workerPassword });
console.log(applied.length > 0 ? `Applied: ${applied.join(', ')}` : 'Schema is up to date');
