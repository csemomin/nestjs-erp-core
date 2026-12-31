import type { INestApplicationContext } from '@nestjs/common';
import pg from 'pg';
import { hashPassword } from '../auth/password.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { ApprovalRulesService } from '../approvals/approval-rules.service.js';
import { ProductsService } from '../products/products.service.js';
import { PurchaseOrdersService } from '../purchasing/purchase-orders.service.js';
import { RequisitionsService } from '../purchasing/requisitions.service.js';
import { SuppliersService } from '../purchasing/suppliers.service.js';
import type { RequestContext } from '../tenancy/request-context.js';
import { provisionTenant } from '../tenancy/provision.js';
import { TenantDb } from '../tenancy/tenant-db.js';
import { WarehousesService } from '../warehouses/warehouses.service.js';
import { asWebhookSecret } from '../webhooks/signature.js';
import { EVENT_TYPES } from '../webhooks/webhook-endpoint.entity.js';
import { WebhookEndpointsService } from '../webhooks/webhook-endpoints.service.js';
import {
  COMPANIES,
  DEMO_PASSWORD,
  type DemoCompany,
  FINANCE_LIMIT_MINOR,
  ROLES,
} from './demo-data.js';

/**
 * Loads the demo companies. Companies and their users are created as the schema owner, since the
 * API has no right to create a tenant. Everything else goes through the same services as real
 * requests, so demo stock has the same history, checks and audit trail.
 */
export async function seed(app: INestApplicationContext, ownerUrl: string): Promise<string[]> {
  const created: string[] = [];
  for (const company of COMPANIES) {
    const people = await createCompany(company, ownerUrl);
    if (!people) continue;
    const catalog = await seedCatalogAndStock(app, people.admin, company);
    if (created.length === 0) await seedWebhook(app, people.admin);
    await seedPurchasing(app, people, catalog, company);
    created.push(company.slug);
  }
  return created;
}

/** Request contexts to act as, so that approvals are given by the right people. */
interface People {
  admin: RequestContext;
  as(role: string): RequestContext | undefined;
  roleIds: Map<string, string>;
}

interface Catalog {
  warehouseIds: string[];
  productIds: string[];
}

/** Null when the company is already there, which makes the seed safe to run on every start. */
async function createCompany(company: DemoCompany, ownerUrl: string): Promise<People | null> {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  try {
    await owner.query('BEGIN');
    const insert = async (sql: string, values: unknown[]): Promise<string | undefined> =>
      (await owner.query<{ id: string }>(sql, values)).rows[0]?.id;

    const tenantId = await provisionTenant(owner, company);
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
    const contexts = new Map<string, RequestContext>();
    for (const user of company.users) {
      const id = await insert(
        `INSERT INTO users (tenant_id, email, name, password_hash) VALUES ($1, $2, $3, $4) RETURNING id`,
        [tenantId, user.email, user.name, passwordHash],
      );
      await owner.query(
        `INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES ($1, $2, $3)`,
        [tenantId, id, roleIds.get(user.role)],
      );
      contexts.set(user.role, { tenantId, userId: id!, requestId: 'demo-seed' });
    }
    await owner.query('COMMIT');
    return {
      admin: contexts.get('Administrator')!,
      as: (role) => contexts.get(role),
      roleIds,
    };
  } finally {
    await owner.end();
  }
}

async function seedCatalogAndStock(
  app: INestApplicationContext,
  ctx: RequestContext,
  company: DemoCompany,
): Promise<Catalog> {
  const db = app.get(TenantDb);
  const inventory = app.get(InventoryService, { strict: false });
  const products = app.get(ProductsService, { strict: false });
  const warehouses = app.get(WarehousesService, { strict: false });

  const warehouseIds: string[] = [];
  const productIds: string[] = [];
  for (const warehouse of company.warehouses) {
    warehouseIds.push((await warehouses.create(ctx, warehouse)).id);
  }
  for (const [index, { costMinor, ...product }] of company.products.entries()) {
    const { id: productId } = await products.create(ctx, product);
    productIds.push(productId);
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
  return { warehouseIds, productIds };
}

/** The first company tells the demo receiver from docker-compose.yml about its orders and stock. */
async function seedWebhook(app: INestApplicationContext, admin: RequestContext): Promise<void> {
  const { DEMO_WEBHOOK_URL: url, DEMO_WEBHOOK_SECRET: secret } = process.env;
  if (!url || !secret) return;
  const signingSecret = asWebhookSecret(secret);
  const endpoints = app.get(WebhookEndpointsService, { strict: false });
  await endpoints.create(admin, { url, events: [...EVENT_TYPES] }, signingSecret);
}

/** One order in every state that a screen has to show, from an open approval to a part delivery. */
async function seedPurchasing(
  app: INestApplicationContext,
  { admin, as, roleIds }: People,
  { warehouseIds, productIds }: Catalog,
  company: DemoCompany,
): Promise<void> {
  const db = app.get(TenantDb);
  const suppliers = app.get(SuppliersService, { strict: false });
  const rules = app.get(ApprovalRulesService, { strict: false });
  const requisitions = app.get(RequisitionsService, { strict: false });
  const orders = app.get(PurchaseOrdersService, { strict: false });

  const supplierIds: string[] = [];
  for (const supplier of company.suppliers) {
    supplierIds.push((await suppliers.create(admin, supplier)).id);
  }
  const managerStep = { minAmountMinor: 0, roleId: roleIds.get('Purchasing manager')! };
  const financeStep = {
    minAmountMinor: FINANCE_LIMIT_MINOR,
    roleId: roleIds.get('Finance controller')!,
  };
  await rules.replace(admin, 'requisition', { steps: [managerStep] });
  await rules.replace(admin, 'purchase_order', { steps: [managerStep, financeStep] });

  const buyer = as('Buyer');
  const manager = as('Purchasing manager');
  const clerk = as('Warehouse clerk');
  if (!buyer || !manager || !clerk) return;

  const request = async (purpose: string, productIndex: number, quantity: number) => {
    const { id } = await db.write(buyer, (tx) =>
      requisitions.create(tx, buyer, {
        purpose,
        lines: [
          {
            productId: productIds[productIndex]!,
            quantity,
            estimatedUnitPriceMinor: company.products[productIndex]!.costMinor,
          },
        ],
      }),
    );
    return requisitions.submit(buyer, id);
  };
  const order = async (purpose: string, productIndex: number, quantity: number) => {
    const requisition = await request(purpose, productIndex, quantity);
    await requisitions.decide(manager, requisition.id, 'APPROVED');
    const { id } = await db.write(buyer, (tx) =>
      orders.create(tx, buyer, {
        requisitionId: requisition.id,
        supplierId: supplierIds[productIndex === 0 ? 1 : 0]!,
        warehouseId: warehouseIds[0]!,
        lines: [
          {
            requisitionLineId: requisition.lines[0]!.id,
            quantity,
            unitPriceMinor: company.products[productIndex]!.costMinor,
          },
        ],
      }),
    );
    return orders.submit(buyer, id);
  };

  await request('Spare crates for the spring sale', 4, 30);
  await order('Gloves for the new shift', 1, 120);
  const waitingForFinance = await order('Work lamps, stock is low', 0, 60);
  await orders.decide(manager, waitingForFinance.id, 'APPROVED');
  const partlyDelivered = await order('Screws for the yearly restock', 5, 150);
  await orders.decide(manager, partlyDelivered.id, 'APPROVED');
  await db.write(clerk, (tx) =>
    orders.receive(tx, clerk, partlyDelivered.id, {
      deliveryNote: 'DN-7781',
      lines: [{ purchaseOrderLineId: partlyDelivered.lines[0]!.id, quantity: 90 }],
    }),
  );
}
