import { readdir } from 'node:fs/promises';
import { DataSource, type MigrationInterface } from 'typeorm';
import { registerPgTypes } from './pg-types.js';

/** Passwords of the two roles that log in. Neither owns the tables, so row level security applies. */
export interface RolePasswords {
  /** The API. Sees one tenant at a time. */
  erp_app: string;
  /** The webhook worker. Sees every tenant, but only the webhook tables. */
  erp_worker: string;
}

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
 * Makes sure the roles of the API and the worker can log in, then applies pending migrations as the
 * schema owner. Nothing else connects as the owner: owners and superusers skip row level security.
 */
export async function migrate(ownerUrl: string, passwords: RolePasswords): Promise<string[]> {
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
    for (const [role, password] of Object.entries(passwords)) {
      await ensureRole(dataSource, role, password);
    }
    const applied = await dataSource.runMigrations({ transaction: 'each' });
    return applied.map((migration) => migration.name);
  } finally {
    await dataSource.destroy();
  }
}

async function ensureRole(dataSource: DataSource, role: string, password: string): Promise<void> {
  await dataSource.query(`
    DO $$ BEGIN
      CREATE ROLE ${role} LOGIN;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END $$`);
  // ALTER ROLE takes no bind parameters, so let PostgreSQL quote the literal.
  const [row] = await dataSource.query<[{ statement: string }]>(
    `SELECT format('ALTER ROLE ${role} PASSWORD %L', $1::text) AS statement`,
    [password],
  );
  await dataSource.query(row.statement);
}
