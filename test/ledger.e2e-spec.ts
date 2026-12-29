import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type Catalog,
  createProduct,
  createWarehouse,
  Harness,
  onHand,
  stockUp,
  type TestTenant,
  type TestUser,
} from './support/harness.js';

describe('double-entry ledger', () => {
  let harness: Harness;
  let tenant: TestTenant;
  let user: TestUser;
  let shelf: Catalog;
  let otherWarehouse: string;

  beforeAll(async () => {
    harness = await Harness.start();
    tenant = await harness.tenant();
    user = await tenant.user();
    shelf = {
      productId: await createProduct(tenant, user),
      warehouseId: await createWarehouse(tenant, user),
    };
    otherWarehouse = await createWarehouse(tenant, user);
  });
  afterAll(() => harness.stop());

  const entryOf = async (sourceId: string) => {
    const { body } = await tenant.get(user, `/ledger/entries?sourceId=${sourceId}`).expect(200);
    expect(body.data).toHaveLength(1);
    return (body.data[0].lines as Record<string, number | string>[]).map((line) => [
      line.accountCode,
      line.debitMinor,
      line.creditMinor,
    ]);
  };
  const operation = async (path: string, body: object) =>
    (await tenant.post(user, path, body).expect(201)).body.operationId as string;

  it('posts every kind of stock event to the right accounts', async () => {
    const { productId, warehouseId } = shelf;
    const lines = [{ productId, quantity: 10 }];
    const adjust = (reason: string, quantityChange: number) =>
      operation('/stock/adjustments', { ...shelf, reason, quantityChange, unitCostMinor: 100 });

    expect(await entryOf(await adjust('OPENING_BALANCE', 100))).toEqual([
      ['1200', 10_000, 0],
      ['3900', 0, 10_000],
    ]);
    const sale = await operation('/stock/issues', { warehouseId, reason: 'SALE', lines });
    expect(await entryOf(sale)).toEqual([
      ['1200', 0, 1_000],
      ['5000', 1_000, 0],
    ]);
    const use = await operation('/stock/issues', { warehouseId, reason: 'INTERNAL_USE', lines });
    expect(await entryOf(use)).toEqual([
      ['1200', 0, 1_000],
      ['5300', 1_000, 0],
    ]);
    expect(await entryOf(await adjust('DAMAGE', -5))).toEqual([
      ['1200', 0, 500],
      ['5500', 500, 0],
    ]);
    expect(await entryOf(await adjust('COUNT_CORRECTION', -5))).toEqual([
      ['1200', 0, 500],
      ['5400', 500, 0],
    ]);
    const transfer = await operation('/stock/transfers', {
      fromWarehouseId: warehouseId,
      toWarehouseId: otherWarehouse,
      lines,
    });
    expect(await entryOf(transfer)).toEqual([
      ['1200', 0, 1_000],
      ['1200', 1_000, 0],
    ]);
  });

  it('matches the stock value to the cent after a parallel mix of operations', async () => {
    const busy = await harness.tenant();
    const keeper = await busy.user();
    const a = await createWarehouse(busy, keeper);
    const b = await createWarehouse(busy, keeper);
    const products = [await createProduct(busy, keeper), await createProduct(busy, keeper)];
    for (const productId of products) {
      await stockUp(busy, keeper, { productId, warehouseId: a }, 97, 333);
      await stockUp(busy, keeper, { productId, warehouseId: a }, 53, 1_019);
    }
    const responses = await Promise.all(
      Array.from({ length: 40 }, (_, i) => {
        const lines = products.map((productId) => ({ productId, quantity: (i % 7) + 1 }));
        const transfer = { fromWarehouseId: a, toWarehouseId: b, lines };
        const issue = { warehouseId: i % 3 === 0 ? b : a, reason: 'SALE', lines };
        return i % 2 === 0
          ? busy.post(keeper, '/stock/transfers', transfer)
          : busy.post(keeper, '/stock/issues', issue);
      }),
    );
    expect(responses.every((response) => [201, 409].includes(response.status))).toBe(true);
    expect(responses.filter((response) => response.status === 201).length).toBeGreaterThan(20);

    const { body: rows } = await busy.get(keeper, '/ledger/stock-reconciliation').expect(200);
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.differenceMinor).toBe(0);
    expect(rows.some((row: { stockValueMinor: number }) => row.stockValueMinor > 0)).toBe(true);

    const { body: trial } = await busy.get(keeper, '/ledger/trial-balance').expect(200);
    expect(trial.totalDebitMinor).toBe(trial.totalCreditMinor);
    expect(trial.totalDebitMinor).toBeGreaterThan(0);
  });

  it('undoes the stock change when the ledger cannot be written', async () => {
    const broken = await harness.tenant();
    const keeper = await broken.user();
    const place = {
      productId: await createProduct(broken, keeper),
      warehouseId: await createWarehouse(broken, keeper),
    };
    await stockUp(broken, keeper, place, 10, 100);
    await harness.owner.query(
      `UPDATE accounts SET system_key = NULL WHERE tenant_id = $1 AND system_key = 'COST_OF_GOODS_SOLD'`,
      [broken.id],
    );
    await broken
      .post(keeper, '/stock/issues', {
        warehouseId: place.warehouseId,
        reason: 'SALE',
        lines: [{ productId: place.productId, quantity: 1 }],
      })
      .expect(500);
    expect((await onHand(broken, keeper, place)).quantity).toBe(10);
  });

  describe('in the database itself', () => {
    let client: pg.Client;
    beforeAll(async () => {
      client = new pg.Client({ connectionString: process.env.DATABASE_URL });
      await client.connect();
    });
    afterAll(() => client.end());

    const insertEntry = async (lines: [debit: number, credit: number][]) => {
      await client.query('BEGIN');
      try {
        await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant.id]);
        const entry = await client.query<{ id: string }>(
          `INSERT INTO journal_entries (memo, source_type, source_id, created_by)
           VALUES ('by hand', 'test', uuidv7(), $1) RETURNING id`,
          [user.id],
        );
        for (const [index, [debit, credit]] of lines.entries()) {
          await client.query(
            `INSERT INTO journal_lines (entry_id, line_no, account_id, debit_minor, credit_minor)
             SELECT $1, $2, id, $3, $4 FROM accounts WHERE code = '1200'`,
            [entry.rows[0]!.id, index, debit, credit],
          );
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    };

    it('refuses to commit an entry that does not balance or has no lines', async () => {
      await expect(
        insertEntry([
          [100, 0],
          [0, 99],
        ]),
      ).rejects.toThrow(/does not balance/);
      await expect(insertEntry([])).rejects.toThrow(/does not balance/);
      await expect(
        insertEntry([
          [100, 0],
          [0, 100],
        ]),
      ).resolves.toBeUndefined();
    });

    it('refuses a line that is both debit and credit', async () => {
      await expect(insertEntry([[100, 100]])).rejects.toThrow(/check constraint/);
    });

    it('does not let the API role change what was posted', async () => {
      for (const table of ['journal_entries', 'journal_lines']) {
        await expect(client.query(`DELETE FROM ${table}`)).rejects.toThrow(/permission denied/);
        await expect(client.query(`UPDATE ${table} SET id = id`)).rejects.toThrow(
          /permission denied/,
        );
      }
    });
  });
});
