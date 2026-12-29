import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createProduct,
  createWarehouse,
  Harness,
  stockUp,
  type TestTenant,
  type TestUser,
} from './support/harness.js';

describe('products and warehouses', () => {
  let harness: Harness;
  let tenant: TestTenant;
  let user: TestUser;

  beforeAll(async () => {
    harness = await Harness.start();
    tenant = await harness.tenant();
    user = await tenant.user();
  });
  afterAll(() => harness.stop());

  const create = (sku: string, name = 'Lamp') =>
    tenant.post(user, '/products', { sku, name, unit: 'piece' });

  it('creates, changes and finds a product', async () => {
    const { body: product } = await create('LMP-1', 'Desk lamp').expect(201);
    const { body: changed } = await tenant
      .patch(user, `/products/${product.id}`, { name: 'Desk lamp, brass' })
      .expect(200);
    expect(changed).toMatchObject({ sku: 'LMP-1', name: 'Desk lamp, brass', reorderLevel: 0 });
    const { body: found } = await tenant.get(user, '/products?search=brass').expect(200);
    expect(found.meta.total).toBe(1);
  });

  it('treats search wildcards as plain text', async () => {
    await create('PCT-1', '50% wool blanket').expect(201);
    const { body } = await tenant.get(user, '/products?search=0%25%20w').expect(200);
    expect(body.meta.total).toBe(1);
    const { body: none } = await tenant.get(user, '/products?search=%25%25').expect(200);
    expect(none.meta.total).toBe(0);
  });

  it('refuses a duplicate SKU and unknown fields', async () => {
    await create('DUP-1').expect(201);
    expect((await create('DUP-1').expect(409)).body.code).toBe('DUPLICATE');
    await tenant
      .post(user, '/products', { sku: 'X-1', name: 'x', unit: 'piece', deletedAt: null })
      .expect(400);
  });

  it('answers 400, not 500, for null and for characters that cannot be stored', async () => {
    const id = await createProduct(tenant, user);
    await tenant.patch(user, `/products/${id}`, { name: null }).expect(400);
    await tenant.patch(user, `/products/${id}`, { name: 'a\u0000b' }).expect(400);
  });

  it('soft deletes: hidden from lists, SKU free again, history intact', async () => {
    const { body: old } = await create('SOFT-1').expect(201);
    await tenant.delete(user, `/products/${old.id}`).expect(204);

    const { body: list } = await tenant.get(user, '/products?search=SOFT-1').expect(200);
    expect(list.meta.total).toBe(0);
    const { body: kept } = await tenant.get(user, `/products/${old.id}`).expect(200);
    expect(kept.deletedAt).not.toBeNull();

    await create('SOFT-1').expect(201);
    const { body: clash } = await tenant.post(user, `/products/${old.id}/restore`).expect(409);
    expect(clash.code).toBe('DUPLICATE');
  });

  it('will not delete a product or warehouse that holds stock', async () => {
    const productId = await createProduct(tenant, user);
    const warehouseId = await createWarehouse(tenant, user);
    await stockUp(tenant, user, { productId, warehouseId }, 1, 10);
    for (const path of [`/products/${productId}`, `/warehouses/${warehouseId}`]) {
      expect((await tenant.delete(user, path).expect(409)).body.code).toBe('HAS_STOCK');
    }
  });

  it('records who changed what', async () => {
    const { body: product } = await create('AUD-1', 'Before').expect(201);
    await tenant.patch(user, `/products/${product.id}`, { name: 'After' }).expect(200);
    const { body } = await tenant.get(user, `/audit-logs?entityId=${product.id}`).expect(200);
    expect(body.data).toHaveLength(2);
    expect(body.data[0]).toMatchObject({
      action: 'product.update',
      actorId: user.id,
      before: { name: 'Before' },
      after: { name: 'After' },
    });
  });
});
