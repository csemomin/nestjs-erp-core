import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';

/**
 * An open transaction with the tenant already set. Services that write take a Tx as their first
 * argument, so "this must run inside the caller's transaction" is checked by the compiler.
 */
export type Tx = EntityManager;

type TenantScope = { tenantId: string };

/** The only door to tenant data. Outside of it, row level security returns no rows. */
@Injectable()
export class TenantDb {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(ENV) private readonly env: Env,
  ) {}

  write<T>(scope: TenantScope, work: (tx: Tx) => Promise<T>): Promise<T> {
    // READ COMMITTED plus explicit row locks: see docs/adr/0001-stock-locking.md.
    return this.dataSource.transaction('READ COMMITTED', async (tx) => {
      // The guard has refused the request before this. PostgreSQL refuses it if the guard is wrong.
      if (this.env.readOnly) await tx.query('SET TRANSACTION READ ONLY');
      await enter(tx, scope);
      return work(tx);
    });
  }

  /** One snapshot for the whole callback, so a page and its total, or two sums, always agree. */
  read<T>(scope: TenantScope, work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.dataSource.transaction('REPEATABLE READ', async (tx) => {
      await tx.query('SET TRANSACTION READ ONLY');
      await enter(tx, scope);
      return work(tx);
    });
  }
}

/** Transaction-local settings (third argument), so a pooled connection never keeps a tenant. */
async function enter(tx: Tx, { tenantId }: TenantScope): Promise<void> {
  await tx.query(
    `SELECT set_config('app.tenant_id', $1, true), set_config('lock_timeout', '5s', true)`,
    [tenantId],
  );
}
