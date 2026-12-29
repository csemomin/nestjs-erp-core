import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

describe('stock operations', () => {
  let harness: Harness;
  let tenant: TestTenant;
  let user: TestUser;
  let shelf: Catalog;

  beforeAll(async () => {
    harness = await Harness.start();
    tenant = await harness.tenant();
    user = await tenant.user();
  });
  afterAll(() => harness.stop());

  beforeEach(async () => {
    shelf = {
      productId: await createProduct(tenant, user),
      warehouseId: await createWarehouse(tenant, user),
    };
  });

  const issue = (lines: object[]) =>
    tenant.post(user, '/stock/issues', {
      warehouseId: shelf.warehouseId,
      reason: 'SALE',
      lines,
    });

  it('issues at the weighted average cost', async () => {
    await stockUp(tenant, user, shelf, 10, 100);
    await stockUp(tenant, user, shelf, 10, 200);
    const { body } = await issue([{ productId: shelf.productId, quantity: 4 }]).expect(201);
    expect(body.movements[0]).toMatchObject({ quantity: -4, valueMinor: -600, reason: 'SALE' });
    expect(await onHand(tenant, user, shelf)).toEqual({ quantity: 16, valueMinor: 2_400 });
  });

  it('rolls back every line when one is short', async () => {
    await stockUp(tenant, user, shelf, 10, 100);
    const scarce = await createProduct(tenant, user);
    const { body } = await issue([
      { productId: shelf.productId, quantity: 5 },
      { productId: scarce, quantity: 1 },
    ]).expect(409);
    expect(body).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      productId: scarce,
      requested: 1,
      available: 0,
    });
    expect((await onHand(tenant, user, shelf)).quantity).toBe(10);
  });

  it('counts repeated lines of one product together', async () => {
    await stockUp(tenant, user, shelf, 5, 100);
    const line = { productId: shelf.productId, quantity: 3 };
    await issue([line, line]).expect(409);
    expect((await onHand(tenant, user, shelf)).quantity).toBe(5);
  });

  it('moves value with the goods in a transfer', async () => {
    await stockUp(tenant, user, shelf, 3, 100);
    const target = { ...shelf, warehouseId: await createWarehouse(tenant, user) };
    await tenant
      .post(user, '/stock/transfers', {
        fromWarehouseId: shelf.warehouseId,
        toWarehouseId: target.warehouseId,
        lines: [{ productId: shelf.productId, quantity: 2 }],
      })
      .expect(201);
    expect(await onHand(tenant, user, shelf)).toEqual({ quantity: 1, valueMinor: 100 });
    expect(await onHand(tenant, user, target)).toEqual({ quantity: 2, valueMinor: 200 });
  });

  it('needs a cost for the first stock and the average after that', async () => {
    const adjust = (body: object) =>
      tenant.post(user, '/stock/adjustments', { ...shelf, reason: 'COUNT_CORRECTION', ...body });
    const refused = await adjust({ quantityChange: 5 }).expect(422);
    expect(refused.body.code).toBe('UNIT_COST_REQUIRED');
    await adjust({ quantityChange: 5, unitCostMinor: 80 }).expect(201);
    await adjust({ quantityChange: 5 }).expect(201);
    expect(await onHand(tenant, user, shelf)).toEqual({ quantity: 10, valueMinor: 800 });
  });

  it('validates input before touching the database', async () => {
    const quantities = [0, -1, 1.5, 1_000_001, '5'];
    for (const quantity of quantities) {
      const { body } = await issue([{ productId: shelf.productId, quantity }]).expect(400);
      expect(body.code).toBe('VALIDATION_FAILED');
    }
    await issue([]).expect(400);
  });

  it('requires an Idempotency-Key', async () => {
    const { body } = await harness.http
      .post('/api/v1/stock/issues')
      .auth(user.token, { type: 'bearer' })
      .send({
        warehouseId: shelf.warehouseId,
        reason: 'SALE',
        lines: [{ productId: shelf.productId, quantity: 1 }],
      })
      .expect(400);
    expect(body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('refuses a user without the permission and changes nothing', async () => {
    await stockUp(tenant, user, shelf, 5, 100);
    const reader = await tenant.user(['stock:read']);
    const { body } = await tenant
      .post(reader, '/stock/issues', {
        warehouseId: shelf.warehouseId,
        reason: 'SALE',
        lines: [{ productId: shelf.productId, quantity: 1 }],
      })
      .expect(403);
    expect(body).toMatchObject({ code: 'MISSING_PERMISSION', permission: 'stock:issue' });
    expect((await onHand(tenant, user, shelf)).quantity).toBe(5);
  });

  it('filters and pages stock on the server', async () => {
    const own = await harness.tenant();
    const keeper = await own.user();
    const warehouseId = await createWarehouse(own, keeper);
    for (let i = 0; i < 5; i++) {
      const productId = await createProduct(own, keeper);
      await stockUp(own, keeper, { productId, warehouseId }, i + 1, 10);
      await own.patch(keeper, `/products/${productId}`, { reorderLevel: 2 }).expect(200);
    }
    const page = await own.get(keeper, '/stock?page=2&pageSize=2').expect(200);
    expect(page.body.meta).toEqual({ page: 2, pageSize: 2, total: 5 });
    expect(page.body.data.map((row: { quantity: number }) => row.quantity)).toEqual([3, 4]);
    const low = await own.get(keeper, '/stock?lowStock=true').expect(200);
    expect(low.body.meta.total).toBe(2);
  });
});
