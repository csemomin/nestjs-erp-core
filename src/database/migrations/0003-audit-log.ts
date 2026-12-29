import type { MigrationInterface, QueryRunner } from 'typeorm';
import { secureTenantTable, TENANT_COLUMNS } from '../schema-helpers.js';

export class AuditLog1798500000003 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE audit_logs (${TENANT_COLUMNS},
        actor_id uuid NOT NULL,
        request_id text NOT NULL,
        action text NOT NULL,
        entity_type text NOT NULL,
        entity_id uuid NOT NULL,
        before jsonb,
        after jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        FOREIGN KEY (tenant_id, actor_id) REFERENCES users (tenant_id, id)
      )`);
    await runner.query(
      `CREATE INDEX ON audit_logs (tenant_id, entity_type, entity_id, created_at DESC)`,
    );
    await runner.query(`CREATE INDEX ON audit_logs (tenant_id, created_at DESC)`);
    // No UPDATE or DELETE: the API cannot rewrite history.
    await secureTenantTable(runner, 'audit_logs', 'SELECT, INSERT');
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DROP TABLE audit_logs`);
  }
}
