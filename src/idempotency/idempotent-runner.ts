import { Injectable } from '@nestjs/common';
import { Problem } from '../common/problem.js';
import type { RequestContext } from '../tenancy/request-context.js';
import { TenantDb, type Tx } from '../tenancy/tenant-db.js';
import type { IdempotencyHandle } from './idempotency.js';
import { requestHash } from './request-hash.js';

/**
 * Runs a write at most once per Idempotency-Key.
 *
 * The key is inserted in the same transaction as the work, so there is no "in progress" state to
 * clean up. A second request with the same key waits on the unique index: if the first commits, it
 * reads the stored answer; if the first rolls back, it does the work itself.
 */
@Injectable()
export class IdempotentRunner {
  constructor(private readonly db: TenantDb) {}

  run<T extends object>(
    ctx: RequestContext,
    handle: IdempotencyHandle,
    operation: string,
    payload: unknown,
    work: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    const hash = requestHash(operation, payload);
    return this.db.write(ctx, async (tx) => {
      const claimed = await tx.query<unknown[]>(
        `INSERT INTO idempotency_keys (user_id, key, request_hash) VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING RETURNING key`,
        [ctx.userId, handle.key, hash],
      );
      if (claimed.length === 0) return this.replay<T>(tx, ctx, handle, hash);

      const response = await work(tx);
      await tx.query(`UPDATE idempotency_keys SET response = $3 WHERE user_id = $1 AND key = $2`, [
        ctx.userId,
        handle.key,
        JSON.stringify(response),
      ]);
      return response;
    });
  }

  private async replay<T>(
    tx: Tx,
    ctx: RequestContext,
    handle: IdempotencyHandle,
    hash: string,
  ): Promise<T> {
    const [stored] = await tx.query<{ request_hash: string; response: T }[]>(
      `SELECT request_hash, response FROM idempotency_keys WHERE user_id = $1 AND key = $2`,
      [ctx.userId, handle.key],
    );
    if (stored?.request_hash !== hash) {
      throw Problem.unprocessable(
        'IDEMPOTENCY_KEY_REUSED',
        'This Idempotency-Key was already used for a different request',
      );
    }
    handle.markReplayed();
    return stored.response;
  }
}
