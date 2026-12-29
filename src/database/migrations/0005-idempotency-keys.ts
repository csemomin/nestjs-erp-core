import type { MigrationInterface, QueryRunner } from 'typeorm';
import { secureTenantTable } from '../schema-helpers.js';

export class IdempotencyKeys1798500000005 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE idempotency_keys (
        tenant_id uuid NOT NULL DEFAULT current_tenant_id() REFERENCES tenants (id),
        user_id uuid NOT NULL,
        key text NOT NULL,
        request_hash text NOT NULL,
        response jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (tenant_id, user_id, key),
        FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id)
      )`);
    await runner.query(`CREATE INDEX ON idempotency_keys (created_at)`);
    await secureTenantTable(runner, 'idempotency_keys', 'SELECT, INSERT, UPDATE');
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DROP TABLE idempotency_keys`);
  }
}
