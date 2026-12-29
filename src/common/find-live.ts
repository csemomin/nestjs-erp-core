import { In, type EntityTarget, type FindOptionsWhere } from 'typeorm';
import type { Tx } from '../tenancy/tenant-db.js';
import { Problem } from './problem.js';

interface SoftDeletable {
  id: string;
  deletedAt: Date | null;
}

/**
 * Loads one live row and locks it until commit. "share" lets others read and use the row but not
 * change or delete it; "update" is for the request that changes it.
 */
export async function lockLive<T extends SoftDeletable>(
  tx: Tx,
  entity: EntityTarget<T>,
  label: string,
  id: string,
  mode: 'share' | 'update',
): Promise<T> {
  const row = await tx.findOne(entity, {
    where: { id } as FindOptionsWhere<T>,
    lock: { mode: mode === 'share' ? 'pessimistic_read' : 'pessimistic_write' },
  });
  if (!row) throw Problem.notFound(label, id);
  return row;
}

/**
 * Share-locks every row a document refers to, in id order so that two requests always lock in the
 * same order. A missing or deleted row is a mistake in the request body, hence 422 and not 404.
 */
export async function shareLockReferences<T extends SoftDeletable>(
  tx: Tx,
  entity: EntityTarget<T>,
  label: string,
  ids: string[],
): Promise<Map<string, T>> {
  const wanted = [...new Set(ids)];
  const rows = await tx.find(entity, {
    where: { id: In(wanted) } as FindOptionsWhere<T>,
    order: { id: 'ASC' } as never,
    lock: { mode: 'pessimistic_read' },
  });
  const found = new Map(rows.map((row) => [row.id, row]));
  const missing = wanted.filter((id) => !found.has(id));
  if (missing.length > 0) {
    throw Problem.unprocessable('UNKNOWN_REFERENCE', `${label} does not exist or was deleted`, {
      missing,
    });
  }
  return found;
}
