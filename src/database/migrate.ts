import { readdir } from 'node:fs/promises';
import { DataSource, type MigrationInterface } from 'typeorm';
import { registerPgTypes } from './pg-types.js';

export const APP_ROLE = 'erp_app';

type MigrationClass = new () => MigrationInterface;

async function loadMigrations(): Promise<MigrationClass[]> {
  const directory = new URL('./migrations/', import.meta.url);
  const files = (await readdir(directory)).filter((file) => /^\d+.*(?<!\.d)\.(js|ts)$/.test(file));
  const modules = await Promise.all(
    files.sort().map((file) => import(new URL(file, directory).href) as Promise<object>),
  );
  return modules.flatMap((module) => Object.values(module) as MigrationClass[]);
}

/**
 * Applies pending migrations as the schema owner, then makes sure the API's own role can log in.
 * The API never connects as the owner: owners and superusers skip row level security.
 */
export async function migrate(ownerUrl: string, appPassword: string): Promise<string[]> {
  registerPgTypes();
  const dataSource = new DataSource({
    type: 'postgres',
    url: ownerUrl,
    applicationName: 'erp-migrate',
    migrations: await loadMigrations(),
    migrationsTableName: 'schema_migrations',
  });
  await dataSource.initialize();
  try {
    await ensureAppRole(dataSource, appPassword);
    const applied = await dataSource.runMigrations({ transaction: 'each' });
    return applied.map((migration) => migration.name);
  } finally {
    await dataSource.destroy();
  }
}

async function ensureAppRole(dataSource: DataSource, password: string): Promise<void> {
  await dataSource.query(`
    DO $$ BEGIN
      CREATE ROLE ${APP_ROLE} LOGIN;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END $$`);
  // ALTER ROLE takes no bind parameters, so let PostgreSQL quote the literal.
  const [row] = await dataSource.query<[{ statement: string }]>(
    `SELECT format('ALTER ROLE ${APP_ROLE} PASSWORD %L', $1::text) AS statement`,
    [password],
  );
  await dataSource.query(row.statement);
}
