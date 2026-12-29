import { Injectable } from '@nestjs/common';
import type { RequestContext } from '../tenancy/request-context.js';
import type { Tx } from '../tenancy/tenant-db.js';
import { AuditLog } from './audit-log.entity.js';

export interface AuditEvent {
  /** "<entity>.<verb>", for example "product.update". */
  action: `${string}.${string}`;
  entityId: string;
  before?: object | null;
  after?: object | null;
}

@Injectable()
export class AuditService {
  /** Same transaction as the change itself: no change without a record, no record of a rollback. */
  async record(tx: Tx, ctx: RequestContext, event: AuditEvent): Promise<void> {
    await tx.insert(AuditLog, {
      actorId: ctx.userId,
      requestId: ctx.requestId,
      action: event.action,
      entityType: event.action.split('.')[0],
      entityId: event.entityId,
      before: snapshot(event.before),
      after: snapshot(event.after),
    });
  }
}

/** Copies now, so a later change to the same object cannot alter what was recorded. */
function snapshot(record?: object | null): Record<string, never> | null {
  return record ? (JSON.parse(JSON.stringify(record)) as Record<string, never>) : null;
}
