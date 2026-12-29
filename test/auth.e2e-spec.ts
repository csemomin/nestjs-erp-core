import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Harness, PASSWORD, type TestTenant, type TestUser } from './support/harness.js';

describe('auth', () => {
  let harness: Harness;
  let tenant: TestTenant;
  let user: TestUser;

  beforeAll(async () => {
    harness = await Harness.start();
    tenant = await harness.tenant();
    user = await tenant.user(['product:read']);
  });
  afterAll(() => harness.stop());

  const login = (body: object) => harness.http.post('/api/v1/auth/login').send(body);
  const refresh = (refreshToken: string) =>
    harness.http.post('/api/v1/auth/refresh').send({ refreshToken });

  it('signs in and describes the user', async () => {
    const me = await tenant.get(user, '/auth/me').expect(200);
    expect(me.body).toMatchObject({
      email: user.email,
      tenant: tenant.slug,
      currency: 'EUR',
      permissions: ['product:read'],
    });
    expect(JSON.stringify(me.body)).not.toContain('scrypt');
  });

  it('gives the same answer for a wrong password, email and company', async () => {
    const attempts = [
      { tenant: tenant.slug, email: user.email, password: 'wrong' },
      { tenant: tenant.slug, email: 'nobody@e2e.example', password: PASSWORD },
      { tenant: 'no-such-company', email: user.email, password: PASSWORD },
    ];
    for (const attempt of attempts) {
      const response = await login(attempt).expect(401);
      expect(response.body.code).toBe('BAD_CREDENTIALS');
    }
  });

  it('throttles repeated sign-in attempts for one account', async () => {
    const attempt = { tenant: tenant.slug, email: 'target@e2e.example', password: 'guess' };
    for (let i = 0; i < 10; i++) await login(attempt).expect(401);
    const blocked = await login(attempt).expect(429);
    expect(blocked.body.code).toBe('TOO_MANY_ATTEMPTS');
  });

  it('lets a refresh token work once, even when two requests race', async () => {
    const { body } = await login({
      tenant: tenant.slug,
      email: user.email,
      password: PASSWORD,
    }).expect(200);
    const race = await Promise.all([refresh(body.refreshToken), refresh(body.refreshToken)]);
    expect(race.map((response) => response.status).sort()).toEqual([200, 401]);
  });

  it('rejects missing, malformed and tampered tokens', async () => {
    await harness.http.get('/api/v1/auth/me').expect(401);
    await harness.http.get('/api/v1/auth/me').auth('nonsense', { type: 'bearer' }).expect(401);
    await harness.http
      .get('/api/v1/auth/me')
      .auth(`${user.token.slice(0, -4)}AAAA`, { type: 'bearer' })
      .expect(401);
  });

  it('answers with problem+json and the request id', async () => {
    const response = await harness.http
      .get('/api/v1/auth/me')
      .set('X-Request-Id', 'trace-12345678')
      .expect(401);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED', requestId: 'trace-12345678' });
  });

  it('reports health without a token', async () => {
    await harness.http.get('/health/live').expect(200);
    await harness.http
      .get('/health/ready')
      .expect(200, { status: 'ok', database: true, redis: true });
  });
});
