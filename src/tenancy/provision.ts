import type pg from 'pg';
import { DEFAULT_CHART } from '../ledger/chart-of-accounts.js';

export interface NewTenant {
  slug: string;
  name: string;
  currency: string;
}

/**
 * Creates a tenant with its chart of accounts, or returns null when the slug is taken. Runs on an
 * owner connection inside the caller's transaction: the API itself may not create tenants.
 */
export async function provisionTenant(
  owner: pg.ClientBase | pg.Pool,
  { slug, name, currency }: NewTenant,
): Promise<string | null> {
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO tenants (slug, name, currency) VALUES ($1, $2, $3)
     ON CONFLICT (slug) DO NOTHING RETURNING id`,
    [slug, name, currency],
  );
  const tenantId = rows[0]?.id;
  if (!tenantId) return null;
  for (const account of DEFAULT_CHART) {
    await owner.query(
      `INSERT INTO accounts (tenant_id, code, name, type, system_key) VALUES ($1, $2, $3, $4, $5)`,
      [tenantId, account.code, account.name, account.type, account.systemKey],
    );
  }
  return tenantId;
}
