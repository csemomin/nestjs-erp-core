import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Baseline1798500000001 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`GRANT USAGE ON SCHEMA public TO erp_app`);

    // Unset means NULL, and "tenant_id = NULL" matches nothing: forgetting to set the tenant
    // returns no rows instead of everyone's rows.
    await runner.query(`
      CREATE FUNCTION current_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$`);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DROP FUNCTION current_tenant_id()`);
    await runner.query(`REVOKE USAGE ON SCHEMA public FROM erp_app`);
  }
}
