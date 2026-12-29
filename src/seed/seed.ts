import type { INestApplicationContext } from '@nestjs/common';
import pg from 'pg';
import { hashPassword } from '../auth/password.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { ProductsService } from '../products/products.service.js';
import type { RequestContext } from '../tenancy/request-context.js';
import { TenantDb } from '../tenancy/tenant-db.js';
import { WarehousesService } from '../warehouses/warehouses.service.js';
import { COMPANIES, DEMO_PASSWORD, type DemoCompany, ROLES } from './demo-data.js';

/**
 * Loads the demo companies. Companies and their users are created as the schema owner, since the
 * API has no right to create a tenant. Everything else goes through the same services as real
 * requests, so demo stock has the same history, checks and audit trail.
 */
export async function seed(app: INestApplicationContext, ownerUrl: string): Promise<string[]> {
  const created: string[] = [];
  for (const company of COMPANIES) {
    const ctx = await createCompany(company, ownerUrl);
    if (!ctx) continue;
    await seedCatalogAndStock(app, ctx, company);
    created.push(company.slug);
  }
  return created;
}

/** Null when the company is already there, which makes the seed safe to run on every start. */
async function createCompany(
  company: DemoCompany,
  ownerUrl: string,
): Promise<RequestContext | null> {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  try {
    await owner.query('BEGIN');
    const insert = async (sql: string, values: unknown[]): Promise<string | undefined> =>
      (await owner.query<{ id: string }>(sql, values)).rows[0]?.id;

    const tenantId = await insert(
      `INSERT INTO tenants (slug, name, currency) VALUES ($1, $2, $3)
       ON CONFLICT (slug) DO NOTHING RETURNING id`,
      [company.slug, company.name, company.currency],
    );
    if (!tenantId) {
      await owner.query('ROLLBACK');
      return null;
    }
    const roleIds = new Map<string, string>();
    for (const role of ROLES) {
      const id = await insert(
        `INSERT INTO roles (tenant_id, name, is_system, permissions) VALUES ($1, $2, $3, $4) RETURNING id`,
        [tenantId, role.name, role.isSystem ?? false, role.permissions],
      );
      roleIds.set(role.name, id!);
    }
    const userIds: string[] = [];
    for (const user of company.users) {
      const id = await insert(
        `INSERT INTO users (tenant_id, email, name, password_hash) VALUES ($1, $2, $3, $4) RETURNING id`,
        [tenantId, user.email, user.name, passwordHash],
      );
      await owner.query(
        `INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES ($1, $2, $3)`,
        [tenantId, id, roleIds.get(user.role)],
      );
      userIds.push(id!);
    }
    await owner.query('COMMIT');
    return { tenantId, userId: userIds[0]!, requestId: 'demo-seed' };
  } finally {
    await owner.end();
  }
}

async function seedCatalogAndStock(
  app: INestApplicationContext,
  ctx: RequestContext,
  company: DemoCompany,
): Promise<void> {
  const db = app.get(TenantDb);
  const inventory = app.get(InventoryService, { strict: false });
  const products = app.get(ProductsService, { strict: false });
  const warehouses = app.get(WarehousesService, { strict: false });

  const warehouseIds: string[] = [];
  for (const warehouse of company.warehouses) {
    warehouseIds.push((await warehouses.create(ctx, warehouse)).id);
  }
  for (const [index, { costMinor, ...product }] of company.products.entries()) {
    const { id: productId } = await products.create(ctx, product);
    // The first two products start below their reorder level, so the low-stock filter has rows.
    const opening = index < 2 ? Math.ceil(product.reorderLevel / 2) : product.reorderLevel * 3;
    await db.write(ctx, (tx) =>
      inventory.adjust(tx, ctx, {
        productId,
        warehouseId: warehouseIds[0]!,
        quantityChange: opening,
        unitCostMinor: costMinor,
        reason: 'OPENING_BALANCE',
      }),
    );
    const secondWarehouse = warehouseIds[1];
    if (secondWarehouse && index >= 2) {
      await db.write(ctx, (tx) =>
        inventory.transfer(tx, ctx, {
          fromWarehouseId: warehouseIds[0]!,
          toWarehouseId: secondWarehouse,
          lines: [{ productId, quantity: product.reorderLevel }],
        }),
      );
    }
  }
}
