import type { MigrationInterface, QueryRunner } from 'typeorm';
import { secureTenantTable, TENANT_COLUMNS } from '../schema-helpers.js';

export class ProductsWarehouses1798500000004 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE products (${TENANT_COLUMNS},
        sku text NOT NULL,
        name text NOT NULL,
        unit text NOT NULL,
        reorder_level bigint NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz
      )`);
    // Partial: deleting a product frees its SKU for reuse.
    await runner.query(
      `CREATE UNIQUE INDEX products_live_sku ON products (tenant_id, sku) WHERE deleted_at IS NULL`,
    );
    await secureTenantTable(runner, 'products', 'SELECT, INSERT, UPDATE');

    await runner.query(`
      CREATE TABLE warehouses (${TENANT_COLUMNS},
        code text NOT NULL,
        name text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz
      )`);
    await runner.query(
      `CREATE UNIQUE INDEX warehouses_live_code ON warehouses (tenant_id, code) WHERE deleted_at IS NULL`,
    );
    await secureTenantTable(runner, 'warehouses', 'SELECT, INSERT, UPDATE');
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DROP TABLE warehouses, products`);
  }
}
