import { JwtService } from '@nestjs/jwt';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Harness, PASSWORD, type TestTenant, type TestUser } from './support/harness.js';

describe('while Redis is down', () => {
  const redisUrl = process.env.REDIS_URL;
  let harness: Harness;
  let tenant: TestTenant;
  let user: TestUser;

  beforeAll(async () => {
    const healthy = await Harness.start();
    tenant = await healthy.tenant();
    user = await tenant.user(['product:read']);
    await healthy.stop();

    process.env.REDIS_URL = 'redis://127.0.0.1:1';
    harness = await Harness.start();
  });
  afterAll(async () => {
    process.env.REDIS_URL = redisUrl;
    await harness.stop();
  });

  it('keeps serving signed-in users, with permissions from the database', async () => {
    const token = await harness.app
      .get(JwtService, { strict: false })
      .signAsync({ sub: user.id, tid: tenant.id });
    const get = (path: string) =>
      harness.http.get(`/api/v1${path}`).auth(token, { type: 'bearer' });
    await get('/products').expect(200);
    await get('/stock').expect(403);
  });

  it('answers sign-in with 503 and reports not ready', async () => {
    const response = await harness.http
      .post('/api/v1/auth/login')
      .send({ tenant: tenant.slug, email: user.email, password: PASSWORD })
      .expect(503);
    expect(response.body.code).toBe('SESSION_STORE_UNAVAILABLE');
    await harness.http.get('/health/ready').expect(503);
    await harness.http.get('/health/live').expect(200);
  });
});
