import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createReceiver, type ReceivedEvent } from '../src/receiver/receiver.js';
import { TenantDb } from '../src/tenancy/tenant-db.js';
import { Outbox } from '../src/webhooks/outbox.js';
import { newSecret, sign, verify, type WebhookHeaders } from '../src/webhooks/signature.js';
import { EVENT_TYPES } from '../src/webhooks/webhook-endpoint.entity.js';
import { WebhookEndpointsService } from '../src/webhooks/webhook-endpoints.service.js';
import type { WorkerOptions } from '../src/worker/options.js';
import { WebhookWorker } from '../src/worker/webhook-worker.js';
import {
  type Catalog,
  createProduct,
  createWarehouse,
  Harness,
  onHand,
  TestTenant,
  type TestUser,
} from './support/harness.js';
import { RedisSwitch } from './support/redis-switch.js';

const ATTEMPTS = 3;
const redisUrl = () => process.env.REDIS_URL!;
const until = (check: () => Promise<void> | void) => vi.waitFor(check, { timeout: 15_000 });

interface Delivery {
  id: string;
  eventId: string;
  status: string;
  attempts: number;
  lastStatusCode: number | null;
  lastError: string | null;
}

describe('webhooks', () => {
  let harness: Harness;
  let tenant: TestTenant;
  let admin: TestUser;
  let shelf: Catalog;
  /** Undone after each test, last one first. */
  let cleanup: (() => Promise<unknown>)[];

  beforeAll(async () => {
    process.env.WEBHOOK_TRUSTED_HOSTS = 'localhost';
    harness = await Harness.start();
  });
  afterAll(async () => {
    delete process.env.WEBHOOK_TRUSTED_HOSTS;
    await harness.stop();
  });
  beforeEach(async () => {
    cleanup = [];
    tenant = await harness.tenant();
    admin = await tenant.user();
    shelf = {
      productId: await createProduct(tenant, admin),
      warehouseId: await createWarehouse(tenant, admin),
    };
  });
  afterEach(async () => {
    for (const undo of cleanup.reverse()) await undo();
  });

  const startWorker = (overrides: Partial<WorkerOptions> = {}) => {
    const worker = new WebhookWorker({
      databaseUrl: process.env.TEST_WORKER_DB_URL!,
      redisUrl: redisUrl(),
      trustedHosts: ['localhost'],
      pollMs: 50,
      timeoutMs: 300,
      attempts: ATTEMPTS,
      retryDelayMs: 20,
      ...overrides,
    });
    cleanup.push(() => worker.stop());
  };

  const listen = async (server: http.Server): Promise<string> => {
    server.listen(0);
    await once(server, 'listening');
    cleanup.push(async () => {
      server.closeAllConnections();
      server.close();
    });
    return `http://localhost:${(server.address() as AddressInfo).port}/`;
  };

  const register = (url: string, secret = newSecret()) =>
    harness.app
      .get(WebhookEndpointsService, { strict: false })
      .create(
        { tenantId: tenant.id, userId: admin.id, requestId: 'e2e' },
        { url, events: [...EVENT_TYPES] },
        secret,
      );

  /** The demo receiver, registered for all events. Counts requests and what it really handled. */
  const receiver = async (handle: (event: ReceivedEvent) => void | Promise<void> = () => {}) => {
    const handled: ReceivedEvent[] = [];
    const requestIds: string[] = [];
    const secret = newSecret();
    const server = createReceiver(secret, async (event) => {
      await handle(event);
      handled.push(event);
    });
    server.on('request', ({ headers }) => requestIds.push(String(headers['webhook-id'])));
    const endpoint = await register(await listen(server), secret);
    return { handled, requestIds, endpointId: endpoint.id };
  };

  const adjust = (as = tenant) =>
    as
      .post(admin, '/stock/adjustments', {
        ...shelf,
        quantityChange: 5,
        unitCostMinor: 100,
        reason: 'COUNT_CORRECTION',
      })
      .expect(201);

  const deliveries = async (): Promise<Delivery[]> =>
    (await tenant.get(admin, '/webhook-deliveries?pageSize=100').expect(200)).body.data;

  const expectDelivery = (expected: Partial<Delivery>) =>
    until(async () => expect(await deliveries()).toEqual([expect.objectContaining(expected)]));

  describe('from the change to the receiver', () => {
    it('reports an approved order and its goods receipt, signed', async () => {
      const { handled } = await receiver();
      startWorker();
      const { body: order } = await approvedOrder();
      const { body } = await tenant
        .post(admin, `/purchase-orders/${order.id}/receipts`, {
          lines: [{ purchaseOrderLineId: order.lines[0].id, quantity: 4 }],
        })
        .expect(201);

      await until(() => expect(handled).toHaveLength(2));
      expect(handled.find(({ type }) => type === 'purchase_order.approved')?.data).toMatchObject({
        purchaseOrderId: order.id,
        totalMinor: 1_000,
      });
      expect(handled.find(({ type }) => type === 'goods_receipt.posted')?.data).toMatchObject({
        goodsReceiptId: body.receipt.id,
        number: body.receipt.number,
        lines: [{ productId: shelf.productId, quantity: 4, valueMinor: 400 }],
      });
      await until(async () =>
        expect((await deliveries()).map(({ status }) => status)).toEqual([
          'DELIVERED',
          'DELIVERED',
        ]),
      );
    });

    it('sends nothing when the transaction rolls back', async () => {
      const { requestIds } = await receiver();
      startWorker();
      const failing = harness.app.get(TenantDb).write({ tenantId: tenant.id }, async (tx) => {
        await harness.app.get(Outbox, { strict: false }).publish(tx, 'stock.adjusted', {});
        throw new Error('Something later in the request failed');
      });
      await expect(failing).rejects.toThrow('Something later');

      // A later event arrives alone, so the first one is not just slow.
      await adjust();
      await expectDelivery({ status: 'DELIVERED' });
      expect(requestIds).toHaveLength(1);
    });

    it('sends only the events an endpoint asked for', async () => {
      const { body } = await tenant
        .post(admin, '/webhook-endpoints', {
          url: 'http://localhost:9/',
          events: ['purchase_order.approved'],
        })
        .expect(201);
      expect(body.secret).toMatch(/^whsec_/);
      await adjust();
      expect(await deliveries()).toEqual([]);
    });
  });

  describe('when something fails', () => {
    it('delivers after a restart what was committed while no worker was running', async () => {
      const { handled } = await receiver();
      await adjust();
      await expectDelivery({ status: 'PENDING', attempts: 0 });
      startWorker();
      await expectDelivery({ status: 'DELIVERED', attempts: 1 });
      expect(handled).toHaveLength(1);
    });

    it('repeats with the same id when the worker stops before noting the success', async () => {
      const { handled, requestIds } = await receiver();
      startWorker();
      await adjust();
      await expectDelivery({ status: 'DELIVERED' });

      // What the table looks like if the process dies between the answer and the update.
      await harness.owner.query(
        `UPDATE webhook_deliveries SET status = 'PENDING', queued_at = NULL WHERE tenant_id = $1`,
        [tenant.id],
      );
      await expectDelivery({ status: 'DELIVERED', attempts: 2 });
      expect(requestIds).toHaveLength(2);
      expect(new Set(requestIds).size).toBe(1);
      expect(handled).toHaveLength(1);
    });

    it('does not send again when a finished job runs once more', async () => {
      const { requestIds } = await receiver();
      startWorker();
      await adjust();
      await expectDelivery({ status: 'DELIVERED' });

      const [{ id }] = (await deliveries()) as [Delivery];
      const redis = new Redis(redisUrl());
      const queue = new Queue('webhooks', { connection: redis });
      cleanup.push(async () => {
        await queue.close();
        await redis.quit();
      });
      const job = await queue.add('deliver', { id }, { removeOnComplete: true });
      await until(async () => expect(await queue.getJob(job.id!)).toBeUndefined());
      expect(requestIds).toHaveLength(1);
    });

    it('loses nothing with two workers at once', async () => {
      const { handled } = await receiver();
      startWorker();
      startWorker();
      await Promise.all(Array.from({ length: 30 }, () => adjust()));
      await until(async () => {
        const all = await deliveries();
        expect(all).toHaveLength(30);
        expect(all.every(({ status }) => status === 'DELIVERED')).toBe(true);
      });
      const expected = (await deliveries()).map(({ eventId }) => eventId).sort();
      expect(handled.map(({ id }) => id).sort()).toEqual(expected);
    });

    it('books the change while Redis is down and delivers when it is back', async () => {
      const { handled } = await receiver();
      const redis = new RedisSwitch(new URL(redisUrl()));
      await redis.on();
      cleanup.push(() => redis.off());

      const directUrl = redisUrl();
      process.env.REDIS_URL = redis.url;
      const cutOff = await Harness.start();
      process.env.REDIS_URL = directUrl;
      cleanup.push(() => cutOff.stop());
      startWorker({ redisUrl: redis.url });

      await redis.off();
      await cutOff.http.get('/health/ready').expect(503);
      await adjust(new TestTenant(cutOff, tenant.id, tenant.slug));
      expect(await onHand(tenant, admin, shelf)).toMatchObject({ quantity: 5 });
      await new Promise((resolve) => setTimeout(resolve, 500));
      await expectDelivery({ status: 'PENDING', attempts: 0 });

      await redis.on();
      await expectDelivery({ status: 'DELIVERED' });
      expect(handled).toHaveLength(1);
    });

    it('brings jobs back that Redis has lost', async () => {
      let broken = true;
      const { handled } = await receiver(() => {
        if (broken) throw new Error('Not now');
      });
      startWorker({ retryDelayMs: 3_600_000 });
      await adjust();
      await expectDelivery({ status: 'PENDING', attempts: 1, lastStatusCode: 500 });

      broken = false;
      const [{ id }] = (await deliveries()) as [Delivery];
      const redis = new Redis(redisUrl());
      expect(await redis.del(`bull:webhooks:${id}`)).toBe(1);
      await redis.zrem('bull:webhooks:delayed', id);
      await redis.quit();
      await harness.owner.query(
        `UPDATE webhook_deliveries SET queued_at = now() - interval '11 minutes' WHERE id = $1`,
        [id],
      );
      await expectDelivery({ status: 'DELIVERED', attempts: 2 });
      expect(handled).toHaveLength(1);
    });

    it('tries again after a 500 and is handled once', async () => {
      let failures = 1;
      const { handled, requestIds } = await receiver(() => {
        if (failures-- > 0) throw new Error('Not now');
      });
      startWorker();
      await adjust();
      await expectDelivery({ status: 'DELIVERED', attempts: 2, lastStatusCode: 204 });
      expect(requestIds).toHaveLength(2);
      expect(handled).toHaveLength(1);
    });

    it('gives up on a receiver that never answers, until someone resends', async () => {
      let silent = true;
      const { handled } = await receiver(() => {
        if (silent) return new Promise(() => {});
      });
      startWorker();
      await adjust();
      await expectDelivery({ status: 'DEAD', attempts: ATTEMPTS, lastStatusCode: null });

      silent = false;
      const [{ id }] = (await deliveries()) as [Delivery];
      await tenant.post(admin, `/webhook-deliveries/${id}/resend`).expect(200);
      await expectDelivery({ id, status: 'DELIVERED', attempts: ATTEMPTS + 1 });
      expect(handled).toHaveLength(1);

      const again = await tenant.post(admin, `/webhook-deliveries/${id}/resend`).expect(409);
      expect(again.body.code).toBe('NOT_DEAD');
    });

    it('stops sending to an endpoint that was switched off', async () => {
      const { requestIds, endpointId } = await receiver();
      await adjust();
      await tenant
        .patch(admin, `/webhook-endpoints/${endpointId}`, { isActive: false })
        .expect(200);
      await adjust();
      startWorker();
      await expectDelivery({ status: 'DEAD', lastError: 'The endpoint is switched off' });
      expect(requestIds).toEqual([]);
    });
  });

  describe('security', () => {
    it('refuses an internal address when it is saved', async () => {
      const { body } = await tenant
        .post(admin, '/webhook-endpoints', {
          url: 'https://169.254.169.254/latest/meta-data/',
          events: ['stock.adjusted'],
        })
        .expect(422);
      expect(body.code).toBe('UNUSABLE_WEBHOOK_URL');
    });

    it('refuses it again at delivery, in case DNS has changed since', async () => {
      const { requestIds } = await receiver();
      startWorker({ trustedHosts: [] });
      await harness.owner.query(
        `UPDATE webhook_endpoints SET url = replace(url, 'http:', 'https:') WHERE tenant_id = $1`,
        [tenant.id],
      );
      await adjust();
      await expectDelivery({
        status: 'DEAD',
        lastError: 'The host localhost is not on the public internet',
      });
      expect(requestIds).toEqual([]);
    });

    it('does not follow a redirect', async () => {
      const paths: (string | undefined)[] = [];
      const url = await listen(
        http.createServer((request, response) => {
          paths.push(request.url);
          response.writeHead(302, { location: '/internal' }).end();
        }),
      );
      await register(url);
      startWorker();
      await adjust();
      await expectDelivery({ status: 'DEAD', lastStatusCode: 302 });
      expect(new Set(paths)).toEqual(new Set(['/']));
    });

    it('shows a secret once and signs with the new one after a rotation', async () => {
      const requests: { headers: WebhookHeaders; body: string }[] = [];
      const url = await listen(
        http.createServer((request, response) => {
          void text(request).then((body) => {
            requests.push({ headers: request.headers as unknown as WebhookHeaders, body });
            response.writeHead(204).end();
          });
        }),
      );
      const created = await tenant
        .post(admin, '/webhook-endpoints', { url, events: ['stock.adjusted'] })
        .expect(201);
      const rotated = await tenant
        .post(admin, `/webhook-endpoints/${created.body.id}/rotate-secret`)
        .expect(200);
      startWorker();
      await adjust();
      await expectDelivery({ status: 'DELIVERED' });
      const { headers, body } = requests[0]!;
      expect(() => verify(rotated.body.secret, headers, body)).not.toThrow();
      expect(() => verify(created.body.secret, headers, body)).toThrow();

      const list = await tenant.get(admin, '/webhook-endpoints').expect(200);
      const audit = await tenant.get(admin, '/audit-logs').expect(200);
      for (const answer of [list, audit]) expect(answer.text).not.toContain('whsec_');
    });

    it('is not believed by the receiver after a change or a replay', async () => {
      const handled: ReceivedEvent[] = [];
      const secret = newSecret();
      const url = await listen(createReceiver(secret, (event) => void handled.push(event)));
      const send = async (headers: WebhookHeaders, body: string) =>
        (await fetch(url, { method: 'POST', headers: { ...headers }, body })).status;

      const body = '{"type":"stock.adjusted","data":{"quantityChange":5}}';
      const tenMinutesAgo = Date.now() - 600_000;
      expect(await send(sign(secret, 'event-1', body), body.replace('5', '500'))).toBe(401);
      expect(await send(sign(secret, 'event-1', body, tenMinutesAgo), body)).toBe(401);
      expect(handled).toEqual([]);

      const headers = sign(secret, 'event-1', body);
      expect([await send(headers, body), await send(headers, body)]).toEqual([204, 204]);
      expect(handled).toHaveLength(1);
    });

    it("hides one tenant's endpoints and deliveries from another", async () => {
      const { endpointId } = await receiver();
      await adjust();
      const [{ id }] = (await deliveries()) as [Delivery];

      const other = await harness.tenant();
      const stranger = await other.user();
      for (const path of ['/webhook-endpoints', '/webhook-deliveries']) {
        const { body } = await other.get(stranger, path).expect(200);
        expect(body.data).toEqual([]);
      }
      await other.post(stranger, `/webhook-deliveries/${id}/resend`).expect(404);
      await other.post(stranger, `/webhook-endpoints/${endpointId}/rotate-secret`).expect(404);
      await other
        .patch(stranger, `/webhook-endpoints/${endpointId}`, { isActive: false })
        .expect(404);
    });

    it('needs its own permission to change anything', async () => {
      const reader = await tenant.user(['webhook:read']);
      await tenant.get(reader, '/webhook-endpoints').expect(200);
      await tenant
        .post(reader, '/webhook-endpoints', { url: 'https://a.example/', events: EVENT_TYPES })
        .expect(403);
    });

    it('gives neither database role more than it needs', async () => {
      const denied = async (connectionString: string | undefined, sql: string) => {
        const client = new pg.Client({ connectionString });
        await client.connect();
        await expect(client.query(sql)).rejects.toThrow(/permission denied/);
        await client.end();
      };
      await denied(process.env.DATABASE_URL, 'SELECT secret FROM webhook_endpoints');
      const worker = process.env.TEST_WORKER_DB_URL;
      await denied(worker, 'SELECT * FROM stock_levels');
      await denied(worker, 'SELECT * FROM users');
      await denied(worker, `UPDATE webhook_endpoints SET url = 'https://a.example/'`);
    });
  });

  /** Ten units at 1.00, approved by somebody else than the person who ordered them. */
  async function approvedOrder() {
    const manager = await tenant.user();
    const steps = [{ minAmountMinor: 0, roleId: manager.roleId }];
    await tenant.put(admin, '/approval-rules/requisition', { steps }).expect(200);
    await tenant.put(admin, '/approval-rules/purchase_order', { steps }).expect(200);
    const supplier = await tenant
      .post(admin, '/suppliers', { code: 'SUP-1', name: 'Test supplier' })
      .expect(201);
    const requisition = await tenant
      .post(admin, '/requisitions', {
        purpose: 'Test',
        lines: [{ productId: shelf.productId, quantity: 10, estimatedUnitPriceMinor: 100 }],
      })
      .expect(201);
    const approve = async (path: string) => {
      await tenant.post(admin, `${path}/submit`).expect(200);
      return tenant.post(manager, `${path}/approve`).expect(200);
    };
    await approve(`/requisitions/${requisition.body.id}`);
    const order = await tenant
      .post(admin, '/purchase-orders', {
        requisitionId: requisition.body.id,
        supplierId: supplier.body.id,
        warehouseId: shelf.warehouseId,
        lines: [
          { requisitionLineId: requisition.body.lines[0].id, quantity: 10, unitPriceMinor: 100 },
        ],
      })
      .expect(201);
    return approve(`/purchase-orders/${order.body.id}`);
  }
});
