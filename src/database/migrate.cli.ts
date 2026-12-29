import { migrate } from './migrate.js';

const ownerUrl = process.env.DATABASE_OWNER_URL;
const appPassword = process.env.APP_DB_PASSWORD;
if (!ownerUrl || !appPassword) {
  throw new Error('DATABASE_OWNER_URL and APP_DB_PASSWORD are required');
}

const applied = await migrate(ownerUrl, appPassword);
console.log(applied.length > 0 ? `Applied: ${applied.join(', ')}` : 'Schema is up to date');
