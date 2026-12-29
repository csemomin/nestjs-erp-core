import type { MigrationInterface, QueryRunner } from 'typeorm';
import { secureTenantTable } from '../schema-helpers.js';

export class Stock1798500000006 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    // The checks are the last line of defence: whatever the code does, stock cannot go negative
    // and an empty shelf cannot be worth anything.
    await runner.query(`
      CREATE TABLE stock_levels (
        tenant_id uuid NOT NULL DEFAULT current_tenant_id(),
        product_id uuid NOT NULL,
        warehouse_id uuid NOT NULL,
        quantity bigint NOT NULL DEFAULT 0 CHECK (quantity >= 0),
        value_minor bigint NOT NULL DEFAULT 0 CHECK (value_minor >= 0),
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (product_id, warehouse_id),
        CHECK (quantity > 0 OR value_minor = 0),
        FOREIGN KEY (tenant_id, product_id) REFERENCES products (tenant_id, id),
        FOREIGN KEY (tenant_id, warehouse_id) REFERENCES warehouses (tenant_id, id)
      )`);
    await runner.query(`CREATE INDEX ON stock_levels (warehouse_id)`);
    await secureTenantTable(runner, 'stock_levels', 'SELECT, INSERT, UPDATE');

    // seq is assigned while the stock row is locked, so it orders each row's history exactly.
    await runner.query(`
      CREATE TABLE stock_movements (
        seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        id uuid NOT NULL UNIQUE DEFAULT uuidv7(),
        tenant_id uuid NOT NULL DEFAULT current_tenant_id(),
        operation_type text NOT NULL,
        operation_id uuid NOT NULL,
        product_id uuid NOT NULL,
        warehouse_id uuid NOT NULL,
        quantity bigint NOT NULL CHECK (quantity <> 0),
        value_minor bigint NOT NULL,
        balance_quantity bigint NOT NULL CHECK (balance_quantity >= 0),
        balance_value_minor bigint NOT NULL CHECK (balance_value_minor >= 0),
        reason text NOT NULL,
        note text,
        created_by uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        FOREIGN KEY (tenant_id, product_id) REFERENCES products (tenant_id, id),
        FOREIGN KEY (tenant_id, warehouse_id) REFERENCES warehouses (tenant_id, id),
        FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id)
      )`);
    await runner.query(`CREATE INDEX ON stock_movements (tenant_id, seq DESC)`);
    await runner.query(`CREATE INDEX ON stock_movements (product_id, warehouse_id, seq DESC)`);
    await runner.query(`CREATE INDEX ON stock_movements (operation_id)`);
    // Append-only: a mistake is corrected with another movement.
    await secureTenantTable(runner, 'stock_movements', 'SELECT, INSERT');
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DROP TABLE stock_movements, stock_levels`);
  }
}
