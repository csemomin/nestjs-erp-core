import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildOpenApi } from '../src/openapi.js';
import { TenantDb } from '../src/tenancy/tenant-db.js';
import { Harness, PASSWORD, type TestTenant, type TestUser } from './support/harness.js';

describe('in read-only mode', () => {
  let harness: Harness;
  let tenant: TestTenant;
  let user: TestUser;

  beforeAll(async () => {
    process.env.READ_ONLY = 'true';
    harness = await Harness.start();
    tenant = await harness.tenant();
    user = await tenant.user();
  });
  afterAll(async () => {
    delete process.env.READ_ONLY;
    await harness.stop();
  });

  it('refuses every published endpoint that changes something', async () => {
    const changes = Object.entries(buildOpenApi(harness.app).paths).flatMap(([path, operations]) =>
      Object.keys(operations)
        .filter((method) => method !== 'get' && !path.startsWith('/api/v1/auth/'))
        .map((method) => ({ method, path: path.replace(/\{\w+\}/g, randomUUID()) })),
    );
    expect(changes.length).toBeGreaterThan(20);
    for (const { method, path } of changes) {
      const response = await harness.http[method as 'post'](path)
        .auth(user.token, { type: 'bearer' })
        .send({});
      expect([path, response.status, response.body.code]).toEqual([path, 403, 'READ_ONLY']);
    }
  });

  it('still signs in, refreshes, reads and signs out', async () => {
    const login = await harness.http
      .post('/api/v1/auth/login')
      .send({ tenant: tenant.slug, email: user.email, password: PASSWORD })
      .expect(200);
    const refreshed = await harness.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: login.body.refreshToken })
      .expect(200);
    const me = await tenant.get(user, '/auth/me').expect(200);
    expect(me.body.readOnly).toBe(true);
    await tenant.get(user, '/products').expect(200);
    await harness.http
      .post('/api/v1/auth/logout')
      .send({ refreshToken: refreshed.body.refreshToken })
      .expect(204);
  });

  it('has a database transaction that refuses to write, should the guard ever let one through', async () => {
    const write = harness.app
      .get(TenantDb)
      .write({ tenantId: tenant.id }, (tx) =>
        tx.query(`INSERT INTO warehouses (code, name) VALUES ('WH-1', 'Never stored')`),
      );
    await expect(write).rejects.toMatchObject({ driverError: { code: '25006' } });
  });
});
