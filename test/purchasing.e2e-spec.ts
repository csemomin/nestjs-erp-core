import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  code,
  createProduct,
  createWarehouse,
  Harness,
  onHand,
  type TestTenant,
  type TestUser,
} from './support/harness.js';

const FINANCE_LIMIT = 100_000;

describe('purchasing', () => {
  let harness: Harness;
  let tenant: TestTenant;
  let admin: TestUser;
  let buyer: TestUser;
  let manager: TestUser;
  let finance: TestUser;
  let clerk: TestUser;
  let supplierId: string;
  let warehouseId: string;

  beforeAll(async () => {
    harness = await Harness.start();
    tenant = await harness.tenant();
    admin = await tenant.user();
    buyer = await tenant.user([
      'requisition:read',
      'requisition:create',
      'purchase_order:read',
      'purchase_order:create',
    ]);
    const approver = [
      'requisition:read',
      'requisition:approve',
      'purchase_order:read',
      'purchase_order:approve',
    ] as const;
    manager = await tenant.user(approver);
    finance = await tenant.user(approver);
    clerk = await tenant.user(['purchase_order:read', 'goods_receipt:create']);

    const managerStep = { minAmountMinor: 0, roleId: manager.roleId };
    const financeStep = { minAmountMinor: FINANCE_LIMIT, roleId: finance.roleId };
    await tenant.put(admin, '/approval-rules/requisition', { steps: [managerStep] }).expect(200);
    await tenant
      .put(admin, '/approval-rules/purchase_order', { steps: [managerStep, financeStep] })
      .expect(200);

    warehouseId = await createWarehouse(tenant, admin);
    const supplier = await tenant
      .post(admin, '/suppliers', { code: code('SUP'), name: 'Test supplier' })
      .expect(201);
    supplierId = supplier.body.id;
  });
  afterAll(() => harness.stop());

  const requisition = async (quantity: number, unitPrice = 100) => {
    const productId = await createProduct(tenant, admin);
    const { body } = await tenant
      .post(buyer, '/requisitions', {
        purpose: 'Test',
        lines: [{ productId, quantity, estimatedUnitPriceMinor: unitPrice }],
      })
      .expect(201);
    return { id: body.id as string, lineId: body.lines[0].id as string, productId };
  };
  const approvedRequisition = async (quantity: number, unitPrice?: number) => {
    const created = await requisition(quantity, unitPrice);
    await tenant.post(buyer, `/requisitions/${created.id}/submit`).expect(200);
    await tenant.post(manager, `/requisitions/${created.id}/approve`).expect(200);
    return created;
  };
  const orderFor = (
    source: { id: string; lineId: string },
    quantity: number,
    unitPriceMinor = 100,
  ) =>
    tenant.post(buyer, '/purchase-orders', {
      requisitionId: source.id,
      supplierId,
      warehouseId,
      lines: [{ requisitionLineId: source.lineId, quantity, unitPriceMinor }],
    });
  const submittedOrder = async (quantity: number, unitPrice = 100) => {
    const source = await approvedRequisition(quantity, unitPrice);
    const { body } = await orderFor(source, quantity, unitPrice).expect(201);
    await tenant.post(buyer, `/purchase-orders/${body.id}/submit`).expect(200);
    return {
      id: body.id as string,
      lineId: body.lines[0].id as string,
      productId: source.productId,
      requisitionId: source.id,
    };
  };
  const approvedOrder = async (quantity: number, unitPrice?: number) => {
    const order = await submittedOrder(quantity, unitPrice);
    await tenant.post(manager, `/purchase-orders/${order.id}/approve`).expect(200);
    return order;
  };
  const receive = (order: { id: string; lineId: string }, quantity: number, key?: string) =>
    tenant.post(
      clerk,
      `/purchase-orders/${order.id}/receipts`,
      { lines: [{ purchaseOrderLineId: order.lineId, quantity }] },
      key,
    );
  const statusOf = async (path: string) =>
    (await tenant.get(admin, path).expect(200)).body.status as string;

  it('goes from request to stock and ledger', async () => {
    const order = await approvedOrder(10, 250);
    expect(await statusOf(`/requisitions/${order.requisitionId}`)).toBe('ORDERED');

    const first = await receive(order, 4).expect(201);
    expect(first.body.purchaseOrder.status).toBe('PARTIALLY_RECEIVED');
    const second = await receive(order, 6).expect(201);
    expect(second.body.purchaseOrder).toMatchObject({ status: 'RECEIVED' });
    expect(second.body.purchaseOrder.receipts).toHaveLength(2);

    const shelf = { productId: order.productId, warehouseId };
    expect(await onHand(tenant, admin, shelf)).toEqual({ quantity: 10, valueMinor: 2_500 });

    const { body: journal } = await tenant
      .get(admin, `/ledger/entries?sourceId=${first.body.receipt.id}`)
      .expect(200);
    expect(
      journal.data[0].lines.map((line: Record<string, unknown>) => [
        line.accountCode,
        line.debitMinor,
        line.creditMinor,
      ]),
    ).toEqual([
      ['1200', 1_000, 0],
      ['2150', 0, 1_000],
    ]);
  });

  describe('approval', () => {
    it('asks finance as well from the limit on, in order', async () => {
      const order = await submittedOrder(1, FINANCE_LIMIT);
      const path = `/purchase-orders/${order.id}`;

      const early = await tenant.post(finance, `${path}/approve`).expect(403);
      expect(early.body.code).toBe('NOT_YOUR_STEP');

      const first = await tenant.post(manager, `${path}/approve`).expect(200);
      expect(first.body.status).toBe('PENDING_APPROVAL');
      const last = await tenant.post(finance, `${path}/approve`, { comment: 'ok' }).expect(200);
      expect(last.body.status).toBe('APPROVED');
      expect(last.body.approvals.map((step: { status: string }) => step.status)).toEqual([
        'APPROVED',
        'APPROVED',
      ]);
    });

    it('needs one approval just below the limit', async () => {
      const order = await submittedOrder(1, FINANCE_LIMIT - 1);
      const { body } = await tenant.post(manager, `/purchase-orders/${order.id}/approve`);
      expect(body.status).toBe('APPROVED');
    });

    it('refuses someone without the permission or the role', async () => {
      const order = await submittedOrder(1);
      const path = `/purchase-orders/${order.id}/approve`;
      const noPermission = await tenant.post(clerk, path).expect(403);
      expect(noPermission.body.code).toBe('MISSING_PERMISSION');
      const noRole = await tenant.post(admin, path).expect(403);
      expect(noRole.body.code).toBe('NOT_YOUR_STEP');
      expect(await statusOf(`/purchase-orders/${order.id}`)).toBe('PENDING_APPROVAL');
    });

    it('refuses the person who created the document, even with the right role', async () => {
      const source = await approvedRequisition(1);
      const { body: order } = await tenant
        .post(admin, '/purchase-orders', {
          requisitionId: source.id,
          supplierId,
          warehouseId,
          lines: [{ requisitionLineId: source.lineId, quantity: 1, unitPriceMinor: 1 }],
        })
        .expect(201);
      await harness.owner.query(
        `INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES ($1, $2, $3)`,
        [tenant.id, admin.id, manager.roleId],
      );
      await tenant.post(admin, `/purchase-orders/${order.id}/submit`).expect(200);
      const own = await tenant.post(admin, `/purchase-orders/${order.id}/approve`).expect(403);
      expect(own.body.code).toBe('OWN_DOCUMENT');
      await harness.owner.query(`DELETE FROM user_roles WHERE user_id = $1 AND role_id = $2`, [
        admin.id,
        manager.roleId,
      ]);
    });

    it('needs two different people for two steps', async () => {
      const order = await submittedOrder(1, FINANCE_LIMIT);
      await tenant.post(manager, `/purchase-orders/${order.id}/approve`).expect(200);
      await harness.owner.query(
        `INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES ($1, $2, $3)`,
        [tenant.id, manager.id, finance.roleId],
      );
      const again = await tenant.post(manager, `/purchase-orders/${order.id}/approve`).expect(403);
      expect(again.body.code).toBe('ALREADY_DECIDED');
      await harness.owner.query(`DELETE FROM user_roles WHERE user_id = $1 AND role_id = $2`, [
        manager.id,
        finance.roleId,
      ]);
    });

    it('counts a double click on approve once', async () => {
      const order = await submittedOrder(1);
      const approve = () => tenant.post(manager, `/purchase-orders/${order.id}/approve`);
      const responses = await Promise.all([approve(), approve()]);
      expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    });

    it('refuses to approve a requisition that is already ordered', async () => {
      const { requisitionId } = await submittedOrder(1);
      const response = await tenant
        .post(manager, `/requisitions/${requisitionId}/approve`)
        .expect(409);
      expect(response.body.code).toBe('INVALID_STATUS');
    });

    it('lists only what waits for the person asking', async () => {
      const order = await submittedOrder(1, FINANCE_LIMIT);
      const waiting = async (user: TestUser) => {
        const { body } = await tenant
          .get(user, '/purchase-orders?awaitingMe=true&pageSize=100')
          .expect(200);
        return body.data.some((row: { id: string }) => row.id === order.id) as boolean;
      };
      expect([await waiting(manager), await waiting(finance)]).toEqual([true, false]);
      await tenant.post(manager, `/purchase-orders/${order.id}/approve`).expect(200);
      expect([await waiting(manager), await waiting(finance)]).toEqual([false, true]);
    });

    it('keeps the steps of a submitted order when the rules change', async () => {
      const other = await harness.tenant();
      const boss = await other.user();
      const deputy = await other.user();
      const rules = (roleId: string) =>
        other
          .put(boss, '/approval-rules/requisition', { steps: [{ minAmountMinor: 0, roleId }] })
          .expect(200);
      await rules(deputy.roleId);
      const productId = await createProduct(other, boss);
      const lines = [{ productId, quantity: 1, estimatedUnitPriceMinor: 1 }];
      const { body } = await other.post(boss, '/requisitions', { purpose: 'x', lines }).expect(201);
      await other.post(boss, `/requisitions/${body.id}/submit`).expect(200);
      await rules(boss.roleId);
      await other.post(deputy, `/requisitions/${body.id}/approve`).expect(200);
    });

    it('does not approve anything when no rule is set up', async () => {
      const other = await harness.tenant();
      const user = await other.user();
      const productId = await createProduct(other, user);
      const lines = [{ productId, quantity: 1, estimatedUnitPriceMinor: 1 }];
      const { body } = await other.post(user, '/requisitions', { purpose: 'x', lines }).expect(201);
      const refused = await other.post(user, `/requisitions/${body.id}/submit`).expect(409);
      expect(refused.body.code).toBe('NO_APPROVAL_RULE');
    });

    it('requires a first step that covers every amount', async () => {
      await tenant
        .put(admin, '/approval-rules/requisition', {
          steps: [{ minAmountMinor: 500, roleId: manager.roleId }],
        })
        .expect(422);
    });
  });

  describe('ordering', () => {
    it('never orders more than was approved, also when two buyers race', async () => {
      const source = await approvedRequisition(10);
      const race = await Promise.all([orderFor(source, 6), orderFor(source, 6)]);
      expect(race.map((response) => response.status).sort()).toEqual([201, 409]);
      const refused = race.find((response) => response.status === 409)!;
      expect(refused.body).toMatchObject({ code: 'EXCEEDS_REQUISITION', open: 4 });
    });

    it('refuses to order from a requisition that is not approved', async () => {
      const source = await requisition(5);
      expect((await orderFor(source, 5).expect(409)).body.code).toBe('INVALID_STATUS');
    });

    it('gives quantities back when an order is rejected or cancelled', async () => {
      const source = await approvedRequisition(5);
      const { body: first } = await orderFor(source, 5).expect(201);
      expect(await statusOf(`/requisitions/${source.id}`)).toBe('ORDERED');
      await tenant.post(buyer, `/purchase-orders/${first.id}/cancel`).expect(200);
      expect(await statusOf(`/requisitions/${source.id}`)).toBe('APPROVED');

      const { body: second } = await orderFor(source, 5).expect(201);
      await tenant.post(buyer, `/purchase-orders/${second.id}/submit`).expect(200);
      await tenant.post(manager, `/purchase-orders/${second.id}/reject`).expect(400);
      await tenant
        .post(manager, `/purchase-orders/${second.id}/reject`, { comment: 'Too expensive' })
        .expect(200);
      await orderFor(source, 5).expect(201);
    });

    it('numbers documents without gaps, also in parallel', async () => {
      const other = await harness.tenant();
      const user = await other.user();
      const productId = await createProduct(other, user);
      const lines = [{ productId, quantity: 1, estimatedUnitPriceMinor: 1 }];
      const responses = await Promise.all(
        Array.from({ length: 12 }, () =>
          other.post(user, '/requisitions', { purpose: 'x', lines }),
        ),
      );
      const numbers = responses.map((response) => response.body.number as string).sort();
      expect(numbers).toEqual(
        Array.from({ length: 12 }, (_, i) => `PR-${String(i + 1).padStart(6, '0')}`),
      );
    });

    it('keeps records that an open order needs', async () => {
      const order = await approvedOrder(1);
      const paths = [
        `/products/${order.productId}`,
        `/suppliers/${supplierId}`,
        `/warehouses/${warehouseId}`,
      ];
      for (const path of paths) {
        const { body } = await tenant.delete(admin, path).expect(409);
        expect(['ON_OPEN_ORDER', 'HAS_STOCK']).toContain(body.code);
      }
    });
  });

  describe('goods receipt', () => {
    it('refuses goods for an order that is not approved', async () => {
      const order = await submittedOrder(5);
      expect((await receive(order, 5).expect(409)).body.code).toBe('INVALID_STATUS');
      expect(await onHand(tenant, admin, { ...order, warehouseId })).toMatchObject({ quantity: 0 });
    });

    it('never books more than was ordered when deliveries race', async () => {
      const order = await approvedOrder(10);
      const race = await Promise.all(Array.from({ length: 8 }, () => receive(order, 3)));
      expect(race.filter((response) => response.status === 201)).toHaveLength(3);
      expect(race.filter((response) => response.body.code === 'EXCEEDS_ORDER')).toHaveLength(5);
      expect(await onHand(tenant, admin, { ...order, warehouseId })).toMatchObject({ quantity: 9 });
    });

    it('books a repeated delivery once', async () => {
      const order = await approvedOrder(10);
      const key = randomUUID();
      const responses = await Promise.all(Array.from({ length: 5 }, () => receive(order, 5, key)));
      expect(responses.every((response) => response.status === 201)).toBe(true);
      expect(new Set(responses.map((response) => response.body.receipt.number)).size).toBe(1);
      expect(await onHand(tenant, admin, { ...order, warehouseId })).toMatchObject({ quantity: 5 });
    });

    it('cannot cancel an order once goods have arrived', async () => {
      const order = await approvedOrder(2);
      await receive(order, 1).expect(201);
      await tenant.post(buyer, `/purchase-orders/${order.id}/cancel`).expect(409);
    });
  });

  it('leaves stock and ledger equal, and a full audit trail', async () => {
    const order = await approvedOrder(3, 777);
    await receive(order, 3).expect(201);
    const { body: rows } = await tenant.get(admin, '/ledger/stock-reconciliation').expect(200);
    expect(rows[0].stockValueMinor).toBeGreaterThan(0);
    expect(rows[0].differenceMinor).toBe(0);

    const { body: trail } = await tenant.get(admin, `/audit-logs?entityId=${order.id}`).expect(200);
    expect(trail.data.map((log: { action: string }) => log.action).toReversed()).toEqual([
      'purchase_order.create',
      'purchase_order.submit',
      'purchase_order.approve',
      'purchase_order.receive',
    ]);
  });
});
