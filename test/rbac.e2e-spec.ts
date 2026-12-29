import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Harness, type TestTenant, type TestUser } from './support/harness.js';

describe('users and roles', () => {
  let harness: Harness;
  let tenant: TestTenant;
  let admin: TestUser;

  beforeAll(async () => {
    harness = await Harness.start();
    tenant = await harness.tenant();
    admin = await tenant.user();
  });
  afterAll(() => harness.stop());

  it('creates a role and a user who can sign in with it', async () => {
    const { body: role } = await tenant
      .post(admin, '/roles', { name: 'Stock viewer', permissions: ['stock:read'] })
      .expect(201);
    const credentials = { email: 'nina@e2e.example', password: 'a long password' };
    const { body: user } = await tenant
      .post(admin, '/users', { ...credentials, name: 'Nina', roleIds: [role.id] })
      .expect(201);
    expect(user.roles).toEqual([{ id: role.id, name: 'Stock viewer' }]);
    expect(JSON.stringify(user)).not.toMatch(/password|scrypt/i);
    await harness.http
      .post('/api/v1/auth/login')
      .send({ tenant: tenant.slug, ...credentials })
      .expect(200);
  });

  it('takes a permission away from the very next request', async () => {
    const user = await tenant.user(['stock:read', 'product:read']);
    await tenant.get(user, '/stock').expect(200);
    await tenant
      .patch(admin, `/roles/${user.roleId}`, { permissions: ['product:read'] })
      .expect(200);
    await tenant.get(user, '/stock').expect(403);
    await tenant.get(user, '/products').expect(200);
  });

  it('locks out a deactivated user although the token has not expired', async () => {
    const user = await tenant.user(['stock:read']);
    await tenant.get(user, '/stock').expect(200);
    await tenant.patch(admin, `/users/${user.id}`, { isActive: false }).expect(200);
    const { body } = await tenant.get(user, '/stock').expect(401);
    expect(body.code).toBe('ACCOUNT_DISABLED');
  });

  it('does not let people change their own access or the system role', async () => {
    const own = await tenant.patch(admin, `/users/${admin.id}`, { roleIds: [] }).expect(409);
    expect(own.body.code).toBe('OWN_ACCOUNT');
    await harness.owner.query(`UPDATE roles SET is_system = true WHERE id = $1`, [admin.roleId]);
    const system = await tenant
      .patch(admin, `/roles/${admin.roleId}`, { permissions: [] })
      .expect(409);
    expect(system.body.code).toBe('SYSTEM_ROLE');
  });

  it('refuses unknown permissions, roles of another tenant and duplicate emails', async () => {
    await tenant.post(admin, '/roles', { name: 'x', permissions: ['stock:steal'] }).expect(400);
    const stranger = await (await harness.tenant()).user();
    const user = { name: 'x', email: 'dup@e2e.example', password: 'a long password' };
    const foreign = await tenant
      .post(admin, '/users', { ...user, roleIds: [stranger.roleId] })
      .expect(422);
    expect(foreign.body.code).toBe('UNKNOWN_REFERENCE');
    await tenant.post(admin, '/users', { ...user, roleIds: [] }).expect(201);
    await tenant.post(admin, '/users', { ...user, roleIds: [] }).expect(409);
  });

  it('needs the user:manage permission', async () => {
    const user = await tenant.user(['stock:read']);
    await tenant.get(user, '/users').expect(403);
    await tenant.post(user, '/roles', { name: 'mine', permissions: [] }).expect(403);
  });
});
