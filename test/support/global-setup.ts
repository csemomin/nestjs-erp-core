import 'reflect-metadata';
import pg from 'pg';
import { migrate } from '../../src/database/migrate.js';

const APP_PASSWORD = 'app-dev';
const TEST_DATABASE = 'erp_test';

/** Recreates one database for the run. Test files stay independent by each using its own tenant. */
export default async function setup(): Promise<void> {
  const owner = new URL(
    process.env.TEST_OWNER_URL ?? 'postgres://erp_owner:owner-dev@localhost:5433/erp',
  );
  const admin = new pg.Client({ connectionString: owner.href });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DATABASE} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${TEST_DATABASE}`);
  await admin.end();

  owner.pathname = `/${TEST_DATABASE}`;
  await migrate(owner.href, APP_PASSWORD);

  const app = new URL(owner.href);
  app.username = 'erp_app';
  app.password = APP_PASSWORD;
  process.env.TEST_DB_OWNER_URL = owner.href;
  process.env.DATABASE_URL = app.href;
  process.env.REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6380/1';
  process.env.JWT_SECRET = 'e2e-secret-e2e-secret-e2e-secret-e2e';
}
