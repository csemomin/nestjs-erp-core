import { randomUUID } from 'node:crypto';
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

/** The two promises this service makes about stock: never oversold, never counted twice. */
describe('stock under concurrency', () => {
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

  const issue = (quantity: number, key?: string, from: Catalog = shelf) =>
    tenant.post(
      user,
      '/stock/issues',
      {
        warehouseId: from.warehouseId,
        reason: 'SALE',
        lines: [{ productId: from.productId, quantity }],
      },
      key,
    );

  const countBy = (responses: { status: number }[], status: number) =>
    responses.filter((response) => response.status === status).length;

  it('sells the last units once: 50 parallel orders for 20 in stock', async () => {
    await stockUp(tenant, user, shelf, 20, 333);

    const responses = await Promise.all(Array.from({ length: 50 }, () => issue(1)));

    expect(countBy(responses, 201)).toBe(20);
    const refused = responses.filter((response) => response.status !== 201);
    expect(refused.every((response) => response.status === 409)).toBe(true);
    expect(refused.every((response) => response.body.code === 'INSUFFICIENT_STOCK')).toBe(true);
    expect(await onHand(tenant, user, shelf)).toEqual({ quantity: 0, valueMinor: 0 });
  });

  it('keeps an unbroken history: every movement starts where the previous one ended', async () => {
    await stockUp(tenant, user, shelf, 30, 101);
    await Promise.all(Array.from({ length: 12 }, (_, i) => issue((i % 3) + 1)));

    const { body } = await tenant
      .get(user, `/stock/movements?productId=${shelf.productId}&pageSize=100`)
      .expect(200);
    let quantity = 0;
    let value = 0;
    for (const movement of body.data.toReversed()) {
      quantity += movement.quantity;
      value += movement.valueMinor;
      expect(movement).toMatchObject({ balanceQuantity: quantity, balanceValueMinor: value });
    }
    expect(quantity).toBe(30 - 24);
    expect(await onHand(tenant, user, shelf)).toEqual({ quantity, valueMinor: value });
  });

  it('executes once when 10 identical requests arrive together', async () => {
    await stockUp(tenant, user, shelf, 100, 50);
    const key = randomUUID();

    const responses = await Promise.all(Array.from({ length: 10 }, () => issue(3, key)));

    expect(countBy(responses, 201)).toBe(10);
    expect(new Set(responses.map((response) => response.body.operationId)).size).toBe(1);
    const replayed = responses.filter((r) => r.headers['idempotent-replayed'] === 'true');
    expect(replayed).toHaveLength(9);
    expect((await onHand(tenant, user, shelf)).quantity).toBe(97);
  });

  it('returns the first answer when a client retries later', async () => {
    await stockUp(tenant, user, shelf, 10, 50);
    const key = randomUUID();
    const first = await issue(4, key).expect(201);
    const second = await issue(4, key).expect(201);
    expect(second.body).toEqual(first.body);
    expect((await onHand(tenant, user, shelf)).quantity).toBe(6);
  });

  it('refuses a key that comes back with different content', async () => {
    await stockUp(tenant, user, shelf, 10, 50);
    const key = randomUUID();
    await issue(4, key).expect(201);
    const reused = await issue(5, key).expect(422);
    expect(reused.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect((await onHand(tenant, user, shelf)).quantity).toBe(6);
  });

  it('does not remember a failed attempt: the same key works once stock arrives', async () => {
    const key = randomUUID();
    await issue(2, key).expect(409);
    await stockUp(tenant, user, shelf, 5, 50);
    await issue(2, key).expect(201);
    expect((await onHand(tenant, user, shelf)).quantity).toBe(3);
  });

  it('survives opposite transfers of the same products without a deadlock', async () => {
    const other = await createWarehouse(tenant, user);
    const products = [shelf.productId, await createProduct(tenant, user)];
    for (const productId of products) {
      await stockUp(tenant, user, { productId, warehouseId: shelf.warehouseId }, 100, 70);
      await stockUp(tenant, user, { productId, warehouseId: other }, 100, 70);
    }
    const transfer = (from: string, to: string, order: string[]) =>
      tenant.post(user, '/stock/transfers', {
        fromWarehouseId: from,
        toWarehouseId: to,
        lines: order.map((productId) => ({ productId, quantity: 1 })),
      });

    const responses = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        i % 2 === 0
          ? transfer(shelf.warehouseId, other, products)
          : transfer(other, shelf.warehouseId, products.toReversed()),
      ),
    );

    expect(countBy(responses, 201)).toBe(30);
    for (const productId of products) {
      const here = await onHand(tenant, user, { productId, warehouseId: shelf.warehouseId });
      const there = await onHand(tenant, user, { productId, warehouseId: other });
      expect(here.quantity + there.quantity).toBe(200);
      expect(here.valueMinor + there.valueMinor).toBe(14_000);
    }
  });

  it('will not delete a product while stock is arriving on it', async () => {
    const outcomes = await Promise.all([
      tenant.delete(user, `/products/${shelf.productId}`),
      tenant.post(user, '/stock/adjustments', {
        ...shelf,
        quantityChange: 5,
        unitCostMinor: 10,
        reason: 'OPENING_BALANCE',
      }),
    ]);
    // Either the delete won and the stock was refused, or the stock won and the delete was.
    expect([
      [204, 422],
      [409, 201],
    ]).toContainEqual(outcomes.map((response) => response.status));
  });
});
