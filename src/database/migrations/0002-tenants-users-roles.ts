import type { MigrationInterface, QueryRunner } from 'typeorm';
import { secureTenantTable, TENANT_COLUMNS } from '../schema-helpers.js';

export class TenantsUsersRoles1798500000002 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    // The one table without row level security: sign-in has to find a tenant before it has one.
    await runner.query(`
      CREATE TABLE tenants (
        id uuid PRIMARY KEY DEFAULT uuidv7(),
        slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{2,40}$'),
        name text NOT NULL,
        currency char(3) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await runner.query(`GRANT SELECT ON tenants TO erp_app`);

    await runner.query(`
      CREATE TABLE users (${TENANT_COLUMNS},
        email text NOT NULL CHECK (email = lower(email)),
        name text NOT NULL,
        password_hash text NOT NULL,
        is_active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, email)
      )`);
    await secureTenantTable(runner, 'users', 'SELECT, INSERT, UPDATE');

    await runner.query(`
      CREATE TABLE roles (${TENANT_COLUMNS},
        name text NOT NULL,
        is_system boolean NOT NULL DEFAULT false,
        permissions text[] NOT NULL DEFAULT '{}',
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, name)
      )`);
    await secureTenantTable(runner, 'roles', 'SELECT, INSERT, UPDATE');

    // Composite keys: a role can only ever be given to a user of the same tenant.
    await runner.query(`
      CREATE TABLE user_roles (
        tenant_id uuid NOT NULL DEFAULT current_tenant_id(),
        user_id uuid NOT NULL,
        role_id uuid NOT NULL,
        PRIMARY KEY (user_id, role_id),
        FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id),
        FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id)
      )`);
    await runner.query(`CREATE INDEX ON user_roles (role_id)`);
    await secureTenantTable(runner, 'user_roles', 'SELECT, INSERT, UPDATE, DELETE');
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DROP TABLE user_roles, roles, users, tenants`);
  }
}
