import type { EntityTarget, FindOptionsWhere } from 'typeorm';
import { Problem } from '../common/problem.js';
import type { Tx } from '../tenancy/tenant-db.js';

/**
 * Every change to a document starts here. With the row locked, its status cannot change between
 * the check and the update: two approvals or two receipts of one order run one after the other.
 */
export async function lockDocument<T extends { id: string }>(
  tx: Tx,
  entity: EntityTarget<T>,
  label: string,
  id: string,
): Promise<T> {
  const document = await tx.findOne(entity, {
    where: { id } as FindOptionsWhere<T>,
    lock: { mode: 'pessimistic_write' },
  });
  if (!document) throw Problem.notFound(label, id);
  return document;
}
