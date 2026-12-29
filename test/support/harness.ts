import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import supertest from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { hashPassword } from '../../src/auth/password.js';
import { PERMISSIONS, type Permission } from '../../src/rbac/permissions.js';

export const PASSWORD = 'e2e-password';
const passwordHash = hashPassword(PASSWORD);

export interface TestUser {
  id: string;
  email: string;
  roleId: string;
  token: string;
}

/** Boots the real application and talks to it over HTTP, against real PostgreSQL and Redis. */
export class Harness {
  private constructor(
    readonly app: NestExpressApplication,
    /** Owner connection for arranging data and for looking behind the API's back. */
    readonly owner: pg.Pool,
  ) {}

  static async start(): Promise<Harness> {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = module.createNestApplication<NestExpressApplication>({ logger: ['error'] });
    configureApp(app);
    await app.listen(0);
    const owner = new pg.Pool({ connectionString: process.env.TEST_DB_OWNER_URL, max: 4 });
    return new Harness(app, owner);
  }

  async stop(): Promise<void> {
    await this.owner.end();
    await this.app.close();
  }

  get http() {
    return supertest(this.app.getHttpServer());
  }

  async tenant(): Promise<TestTenant> {
    const slug = `t-${randomUUID().slice(0, 12)}`;
    const { rows } = await this.owner.query<{ id: string }>(
      `INSERT INTO tenants (slug, name, currency) VALUES ($1, $1, 'EUR') RETURNING id`,
      [slug],
    );
    return new TestTenant(this, rows[0]!.id, slug);
  }
}

export class TestTenant {
  constructor(
    readonly harness: Harness,
    readonly id: string,
    readonly slug: string,
  ) {}

  /** A signed-in user whose only role holds exactly these permissions. */
  async user(permissions: readonly Permission[] = PERMISSIONS): Promise<TestUser> {
    const { owner } = this.harness;
    const email = `${randomUUID().slice(0, 12)}@e2e.example`;
    const insert = async (sql: string, values: unknown[]) =>
      (await owner.query<{ id: string }>(sql, [this.id, ...values])).rows[0]!.id;

    const id = await insert(
      `INSERT INTO users (tenant_id, email, name, password_hash) VALUES ($1, $2, $2, $3) RETURNING id`,
      [email, await passwordHash],
    );
    const roleId = await insert(
      `INSERT INTO roles (tenant_id, name, permissions) VALUES ($1, $2, $3) RETURNING id`,
      [`role of ${email}`, permissions],
    );
    await owner.query(`INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES ($1, $2, $3)`, [
      this.id,
      id,
      roleId,
    ]);
    const login = await this.harness.http
      .post('/api/v1/auth/login')
      .send({ tenant: this.slug, email, password: PASSWORD })
      .expect(200);
    return { id, email, roleId, token: login.body.accessToken as string };
  }

  get(user: TestUser, path: string) {
    return this.harness.http.get(`/api/v1${path}`).auth(user.token, { type: 'bearer' });
  }

  /** Sends a fresh Idempotency-Key unless the test passes its own. */
  post(user: TestUser, path: string, body: object = {}, key: string = randomUUID()) {
    return this.harness.http
      .post(`/api/v1${path}`)
      .auth(user.token, { type: 'bearer' })
      .set('Idempotency-Key', key)
      .send(body);
  }

  put(user: TestUser, path: string, body: object) {
    return this.harness.http.put(`/api/v1${path}`).auth(user.token, { type: 'bearer' }).send(body);
  }

  patch(user: TestUser, path: string, body: object) {
    return this.harness.http
      .patch(`/api/v1${path}`)
      .auth(user.token, { type: 'bearer' })
      .send(body);
  }

  delete(user: TestUser, path: string) {
    return this.harness.http.delete(`/api/v1${path}`).auth(user.token, { type: 'bearer' });
  }
}

export interface Catalog {
  productId: string;
  warehouseId: string;
}

let sequence = 0;
/** Unique within a test file, valid as a SKU or a warehouse code. */
export const code = (prefix: string) => `${prefix}-${(++sequence).toString().padStart(4, '0')}`;

export async function createProduct(tenant: TestTenant, user: TestUser): Promise<string> {
  const response = await tenant
    .post(user, '/products', { sku: code('SKU'), name: 'Test product', unit: 'piece' })
    .expect(201);
  return response.body.id as string;
}

export async function createWarehouse(tenant: TestTenant, user: TestUser): Promise<string> {
  const response = await tenant
    .post(user, '/warehouses', { code: code('WH'), name: 'Test warehouse' })
    .expect(201);
  return response.body.id as string;
}

export async function stockUp(
  tenant: TestTenant,
  user: TestUser,
  { productId, warehouseId }: Catalog,
  quantityChange: number,
  unitCostMinor: number,
): Promise<void> {
  await tenant
    .post(user, '/stock/adjustments', {
      productId,
      warehouseId,
      quantityChange,
      unitCostMinor,
      reason: 'OPENING_BALANCE',
    })
    .expect(201);
}

export async function onHand(
  tenant: TestTenant,
  user: TestUser,
  { productId, warehouseId }: Catalog,
): Promise<{ quantity: number; valueMinor: number }> {
  const { body } = await tenant
    .get(user, `/stock?productId=${productId}&warehouseId=${warehouseId}`)
    .expect(200);
  const { quantity, valueMinor } = body.data[0] ?? { quantity: 0, valueMinor: 0 };
  return { quantity, valueMinor };
}
