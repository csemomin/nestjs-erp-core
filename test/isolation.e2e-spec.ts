import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type Catalog,
  createProduct,
  createWarehouse,
  Harness,
  stockUp,
  type TestTenant,
  type TestUser,
} from './support/harness.js';

/** What still holds if the application code is wrong. */
describe('guarantees made by the database', () => {
  let harness: Harness;
  let mine: TestTenant;
  let theirs: TestTenant;
  let me: TestUser;
  let them: TestUser;
  let theirShelf: Catalog;
  let appRole: pg.Client;

  beforeAll(async () => {
    harness = await Harness.start();
    [mine, theirs] = [await harness.tenant(), await harness.tenant()];
    [me, them] = [await mine.user(), await theirs.user()];
    theirShelf = {
      productId: await createProduct(theirs, them),
      warehouseId: await createWarehouse(theirs, them),
    };
    await stockUp(theirs, them, theirShelf, 10, 100);
    appRole = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await appRole.connect();
  });
  afterAll(async () => {
    await appRole.end();
    await harness.stop();
  });

  const asTenant = async (tenantId: string, sql: string) => {
    await appRole.query('BEGIN');
    try {
      await appRole.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
      return await appRole.query(sql);
    } finally {
      await appRole.query('ROLLBACK');
    }
  };

  it("hides another tenant's records behind a 404", async () => {
    await mine.get(me, `/products/${theirShelf.productId}`).expect(404);
    await mine.patch(me, `/products/${theirShelf.productId}`, { name: 'Mine now' }).expect(404);
    await mine.delete(me, `/warehouses/${theirShelf.warehouseId}`).expect(404);
    const { body } = await mine.get(me, '/stock').expect(200);
    expect(body.meta.total).toBe(0);
  });

  it("refuses to move another tenant's stock", async () => {
    const { body } = await mine
      .post(me, '/stock/issues', {
        warehouseId: theirShelf.warehouseId,
        reason: 'SALE',
        lines: [{ productId: theirShelf.productId, quantity: 1 }],
      })
      .expect(422);
    expect(body.code).toBe('UNKNOWN_REFERENCE');
  });

  it('protects every table that has a tenant_id', async () => {
    const { rows } = await harness.owner.query<{ table: string; protected: boolean }>(`
      SELECT c.relname AS table,
             c.relrowsecurity AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid)
               AS protected
        FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
       WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
         AND a.attname = 'tenant_id'`);
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.filter((row) => !row.protected)).toEqual([]);
  });

  it('returns nothing when the code forgets to set the tenant', async () => {
    const { rows } = await appRole.query('SELECT * FROM products');
    expect(rows).toEqual([]);
  });

  it("rejects writing a row into another tenant's data", async () => {
    await expect(
      asTenant(
        mine.id,
        `INSERT INTO warehouses (tenant_id, code, name) VALUES ('${theirs.id}', 'SPY', 'Spy')`,
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('rejects negative stock and value on an empty shelf', async () => {
    const update = (set: string) => asTenant(theirs.id, `UPDATE stock_levels SET ${set}`);
    await expect(update('quantity = -1')).rejects.toThrow(/check constraint/);
    await expect(update('quantity = 0')).rejects.toThrow(/check constraint/);
  });

  it('does not let the API role rewrite history', async () => {
    for (const table of ['stock_movements', 'audit_logs']) {
      await expect(asTenant(theirs.id, `DELETE FROM ${table}`)).rejects.toThrow(
        /permission denied/,
      );
      await expect(asTenant(theirs.id, `UPDATE ${table} SET created_at = now()`)).rejects.toThrow(
        /permission denied/,
      );
    }
  });
});
