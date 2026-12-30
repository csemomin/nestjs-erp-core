import type { MigrationInterface, QueryRunner } from 'typeorm';
import { secureTenantTable, TENANT_COLUMNS } from '../schema-helpers.js';

export class Webhooks1798500000010 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE webhook_endpoints (${TENANT_COLUMNS},
        url text NOT NULL,
        events text[] NOT NULL CHECK (cardinality(events) > 0),
        secret text NOT NULL,
        is_active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
    await secureTenantTable(runner, 'webhook_endpoints', 'SELECT, INSERT, UPDATE');
    // The API may write a secret but never read one back. Signing needs it, so the worker may.
    await runner.query(`REVOKE SELECT ON webhook_endpoints FROM erp_app`);
    await runner.query(`
      GRANT SELECT (id, tenant_id, url, events, is_active, created_at, updated_at)
        ON webhook_endpoints TO erp_app`);

    // The outbox: what happened, and one delivery for each endpoint that wants to know. Both are
    // written in the transaction of the change itself.
    await runner.query(`
      CREATE TABLE outbox_events (${TENANT_COLUMNS},
        type text NOT NULL,
        data jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await secureTenantTable(runner, 'outbox_events', 'SELECT, INSERT');

    await runner.query(`
      CREATE TABLE webhook_deliveries (${TENANT_COLUMNS},
        event_id uuid NOT NULL,
        endpoint_id uuid NOT NULL,
        status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'DELIVERED', 'DEAD')),
        attempts int NOT NULL DEFAULT 0,
        last_status_code int,
        last_error text,
        created_at timestamptz NOT NULL DEFAULT now(),
        queued_at timestamptz,
        delivered_at timestamptz,
        UNIQUE (event_id, endpoint_id),
        FOREIGN KEY (tenant_id, event_id) REFERENCES outbox_events (tenant_id, id),
        FOREIGN KEY (tenant_id, endpoint_id) REFERENCES webhook_endpoints (tenant_id, id)
      )`);
    await runner.query(
      `CREATE INDEX webhook_deliveries_pending ON webhook_deliveries (id) WHERE status = 'PENDING'`,
    );
    await runner.query(`CREATE INDEX ON webhook_deliveries (tenant_id, id DESC)`);
    await secureTenantTable(runner, 'webhook_deliveries', 'SELECT, INSERT, UPDATE');

    // One worker serves all tenants. Its own role can do that here and see nothing else.
    await runner.query(`GRANT USAGE ON SCHEMA public TO erp_worker`);
    await runner.query(`GRANT SELECT ON webhook_endpoints, outbox_events TO erp_worker`);
    await runner.query(`GRANT SELECT, UPDATE ON webhook_deliveries TO erp_worker`);
    for (const table of ['webhook_endpoints', 'outbox_events', 'webhook_deliveries']) {
      await runner.query(`CREATE POLICY worker_all_tenants ON ${table} TO erp_worker USING (true)`);
    }

    // Built-in administrators can do everything, so they get the new permissions as well.
    await runner.query(`
      UPDATE roles SET permissions = permissions || '{webhook:read,webhook:manage}'
       WHERE is_system`);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      UPDATE roles SET permissions =
        array_remove(array_remove(permissions, 'webhook:read'), 'webhook:manage')`);
    await runner.query(`DROP TABLE webhook_deliveries, outbox_events, webhook_endpoints`);
    await runner.query(`REVOKE USAGE ON SCHEMA public FROM erp_worker`);
  }
}
