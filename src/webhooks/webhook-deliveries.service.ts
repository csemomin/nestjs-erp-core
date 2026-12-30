import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { type Page, paginate } from '../common/pagination.js';
import { Problem } from '../common/problem.js';
import type { RequestContext } from '../tenancy/request-context.js';
import { TenantDb } from '../tenancy/tenant-db.js';
import type { WebhookDeliveryQueryDto } from './webhook.dto.js';
import { WebhookDelivery } from './webhook-delivery.entity.js';

@Injectable()
export class WebhookDeliveriesService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  list(ctx: RequestContext, query: WebhookDeliveryQueryDto): Promise<Page<WebhookDelivery>> {
    return this.db.read(ctx, (tx) => {
      const deliveries = tx
        .createQueryBuilder(WebhookDelivery, 'delivery')
        .orderBy('delivery.id', 'DESC');
      const { status, endpointId, eventId } = query;
      if (status) deliveries.andWhere('delivery.status = :status', { status });
      if (endpointId) deliveries.andWhere('delivery.endpointId = :endpointId', { endpointId });
      if (eventId) deliveries.andWhere('delivery.eventId = :eventId', { eventId });
      return paginate(deliveries, query);
    });
  }

  /** Only puts the row back to waiting. The worker finds it there, also when Redis is down now. */
  resend(ctx: RequestContext, id: string): Promise<WebhookDelivery> {
    return this.db.write(ctx, async (tx) => {
      const before = await tx.findOne(WebhookDelivery, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!before) throw Problem.notFound('Webhook delivery', id);
      if (before.status !== 'DEAD') {
        throw Problem.conflict(
          'NOT_DEAD',
          'Only a delivery that has failed for good can be resent',
        );
      }
      await tx.update(WebhookDelivery, id, { status: 'PENDING', queuedAt: null });
      const after = await tx.findOneByOrFail(WebhookDelivery, { id });
      await this.audit.record(tx, ctx, {
        action: 'webhook_delivery.resend',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }
}
