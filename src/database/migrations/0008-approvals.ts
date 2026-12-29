import type { MigrationInterface, QueryRunner } from 'typeorm';
import { secureTenantTable, TENANT_COLUMNS } from '../schema-helpers.js';

const DOCUMENT_TYPES = `('requisition', 'purchase_order')`;

export class Approvals1798500000008 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE approval_rules (${TENANT_COLUMNS},
        document_type text NOT NULL CHECK (document_type IN ${DOCUMENT_TYPES}),
        step_no int NOT NULL CHECK (step_no > 0),
        min_amount_minor bigint NOT NULL CHECK (min_amount_minor >= 0),
        role_id uuid NOT NULL,
        UNIQUE (tenant_id, document_type, step_no),
        FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id)
      )`);
    await secureTenantTable(runner, 'approval_rules', 'SELECT, INSERT, UPDATE, DELETE');

    // Copied from the rules when a document is submitted: changing a rule later does not change
    // what an open document still needs.
    await runner.query(`
      CREATE TABLE approval_steps (${TENANT_COLUMNS},
        document_type text NOT NULL CHECK (document_type IN ${DOCUMENT_TYPES}),
        document_id uuid NOT NULL,
        step_no int NOT NULL,
        role_id uuid NOT NULL,
        status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
        decided_by uuid,
        decided_at timestamptz,
        comment text,
        CHECK ((status = 'PENDING') = (decided_by IS NULL)),
        UNIQUE (document_id, step_no),
        FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id),
        FOREIGN KEY (tenant_id, decided_by) REFERENCES users (tenant_id, id)
      )`);
    await secureTenantTable(runner, 'approval_steps', 'SELECT, INSERT, UPDATE');
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DROP TABLE approval_steps, approval_rules`);
  }
}
