import type { MigrationInterface, QueryRunner } from 'typeorm';
import { secureTenantTable, TENANT_COLUMNS } from '../schema-helpers.js';

export class Purchasing1798500000009 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE document_counters (
        tenant_id uuid NOT NULL DEFAULT current_tenant_id() REFERENCES tenants (id),
        prefix text NOT NULL,
        last_number bigint NOT NULL,
        PRIMARY KEY (tenant_id, prefix)
      )`);
    await secureTenantTable(runner, 'document_counters', 'SELECT, INSERT, UPDATE');

    await runner.query(`
      CREATE TABLE suppliers (${TENANT_COLUMNS},
        code text NOT NULL,
        name text NOT NULL,
        email text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz
      )`);
    await runner.query(
      `CREATE UNIQUE INDEX suppliers_live_code ON suppliers (tenant_id, code) WHERE deleted_at IS NULL`,
    );
    await secureTenantTable(runner, 'suppliers', 'SELECT, INSERT, UPDATE');

    await runner.query(`
      CREATE TABLE requisitions (${TENANT_COLUMNS},
        number text NOT NULL,
        status text NOT NULL
          CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'ORDERED')),
        purpose text NOT NULL,
        estimated_total_minor bigint NOT NULL CHECK (estimated_total_minor >= 0),
        requested_by uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, number),
        FOREIGN KEY (tenant_id, requested_by) REFERENCES users (tenant_id, id)
      )`);
    await runner.query(`CREATE INDEX ON requisitions (tenant_id, status, id DESC)`);
    await secureTenantTable(runner, 'requisitions', 'SELECT, INSERT, UPDATE');

    await runner.query(`
      CREATE TABLE requisition_lines (${TENANT_COLUMNS},
        requisition_id uuid NOT NULL,
        line_no int NOT NULL,
        product_id uuid NOT NULL,
        quantity bigint NOT NULL CHECK (quantity > 0),
        estimated_unit_price_minor bigint NOT NULL CHECK (estimated_unit_price_minor >= 0),
        ordered_quantity bigint NOT NULL DEFAULT 0
          CHECK (ordered_quantity BETWEEN 0 AND quantity),
        UNIQUE (requisition_id, line_no),
        FOREIGN KEY (tenant_id, requisition_id) REFERENCES requisitions (tenant_id, id),
        FOREIGN KEY (tenant_id, product_id) REFERENCES products (tenant_id, id)
      )`);
    await secureTenantTable(runner, 'requisition_lines', 'SELECT, INSERT, UPDATE');

    await runner.query(`
      CREATE TABLE purchase_orders (${TENANT_COLUMNS},
        number text NOT NULL,
        status text NOT NULL CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED',
                                               'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED')),
        requisition_id uuid NOT NULL,
        supplier_id uuid NOT NULL,
        warehouse_id uuid NOT NULL,
        total_minor bigint NOT NULL CHECK (total_minor >= 0),
        created_by uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, number),
        FOREIGN KEY (tenant_id, requisition_id) REFERENCES requisitions (tenant_id, id),
        FOREIGN KEY (tenant_id, supplier_id) REFERENCES suppliers (tenant_id, id),
        FOREIGN KEY (tenant_id, warehouse_id) REFERENCES warehouses (tenant_id, id),
        FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id)
      )`);
    await runner.query(`CREATE INDEX ON purchase_orders (tenant_id, status, id DESC)`);
    await secureTenantTable(runner, 'purchase_orders', 'SELECT, INSERT, UPDATE');

    await runner.query(`
      CREATE TABLE purchase_order_lines (${TENANT_COLUMNS},
        purchase_order_id uuid NOT NULL,
        line_no int NOT NULL,
        requisition_line_id uuid NOT NULL,
        product_id uuid NOT NULL,
        quantity bigint NOT NULL CHECK (quantity > 0),
        unit_price_minor bigint NOT NULL CHECK (unit_price_minor >= 0),
        received_quantity bigint NOT NULL DEFAULT 0
          CHECK (received_quantity BETWEEN 0 AND quantity),
        UNIQUE (purchase_order_id, line_no),
        FOREIGN KEY (tenant_id, purchase_order_id) REFERENCES purchase_orders (tenant_id, id),
        FOREIGN KEY (tenant_id, requisition_line_id) REFERENCES requisition_lines (tenant_id, id),
        FOREIGN KEY (tenant_id, product_id) REFERENCES products (tenant_id, id)
      )`);
    await runner.query(`CREATE INDEX ON purchase_order_lines (product_id)`);
    await secureTenantTable(runner, 'purchase_order_lines', 'SELECT, INSERT, UPDATE');

    await runner.query(`
      CREATE TABLE goods_receipts (${TENANT_COLUMNS},
        number text NOT NULL,
        purchase_order_id uuid NOT NULL,
        delivery_note text,
        received_by uuid NOT NULL,
        received_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, number),
        FOREIGN KEY (tenant_id, purchase_order_id) REFERENCES purchase_orders (tenant_id, id),
        FOREIGN KEY (tenant_id, received_by) REFERENCES users (tenant_id, id)
      )`);
    await runner.query(`CREATE INDEX ON goods_receipts (purchase_order_id)`);
    await secureTenantTable(runner, 'goods_receipts', 'SELECT, INSERT');

    await runner.query(`
      CREATE TABLE goods_receipt_lines (${TENANT_COLUMNS},
        goods_receipt_id uuid NOT NULL,
        purchase_order_line_id uuid NOT NULL,
        quantity bigint NOT NULL CHECK (quantity > 0),
        value_minor bigint NOT NULL CHECK (value_minor >= 0),
        UNIQUE (goods_receipt_id, purchase_order_line_id),
        FOREIGN KEY (tenant_id, goods_receipt_id) REFERENCES goods_receipts (tenant_id, id),
        FOREIGN KEY (tenant_id, purchase_order_line_id)
          REFERENCES purchase_order_lines (tenant_id, id)
      )`);
    await secureTenantTable(runner, 'goods_receipt_lines', 'SELECT, INSERT');
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      DROP TABLE goods_receipt_lines, goods_receipts, purchase_order_lines, purchase_orders,
                 requisition_lines, requisitions, suppliers, document_counters`);
  }
}
