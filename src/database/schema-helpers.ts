import type { QueryRunner } from 'typeorm';

/** First columns of every tenant table. The default fills tenant_id from the session. */
export const TENANT_COLUMNS = `
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id uuid NOT NULL DEFAULT current_tenant_id() REFERENCES tenants (id),
  UNIQUE (tenant_id, id)`;

/**
 * Isolates a table per tenant and grants the API role only the verbs it needs. Leaving UPDATE and
 * DELETE out is how the ledger, stock movements and audit log are kept append-only.
 */
export async function secureTenantTable(
  runner: QueryRunner,
  table: string,
  verbs: 'SELECT, INSERT' | 'SELECT, INSERT, UPDATE' | 'SELECT, INSERT, UPDATE, DELETE',
): Promise<void> {
  await runner.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
  await runner.query(`
    CREATE POLICY tenant_isolation ON ${table}
      USING (tenant_id = current_tenant_id())
      WITH CHECK (tenant_id = current_tenant_id())`);
  await runner.query(`GRANT ${verbs} ON ${table} TO erp_app`);
}
