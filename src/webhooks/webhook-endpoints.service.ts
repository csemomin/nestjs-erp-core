import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { type Page, type PageQuery, paginate } from '../common/pagination.js';
import { Problem } from '../common/problem.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import type { RequestContext } from '../tenancy/request-context.js';
import { TenantDb, type Tx } from '../tenancy/tenant-db.js';
import { newSecret } from './signature.js';
import { resolveTarget } from './target.js';
import type {
  CreateWebhookEndpointDto,
  UpdateWebhookEndpointDto,
  WebhookEndpointWithSecretDto,
} from './webhook.dto.js';
import { WebhookEndpoint } from './webhook-endpoint.entity.js';

@Injectable()
export class WebhookEndpointsService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  list(ctx: RequestContext, query: PageQuery): Promise<Page<WebhookEndpoint>> {
    return this.db.read(ctx, (tx) =>
      paginate(
        tx.createQueryBuilder(WebhookEndpoint, 'endpoint').orderBy('endpoint.id', 'DESC'),
        query,
      ),
    );
  }

  async create(
    ctx: RequestContext,
    dto: CreateWebhookEndpointDto,
    secret: string = newSecret(),
  ): Promise<WebhookEndpointWithSecretDto> {
    // Looks the host up in DNS, so it happens before the transaction starts.
    await resolveTarget(dto.url, this.env.webhookTrustedHosts).catch((error: Error) => {
      throw Problem.unprocessable('UNUSABLE_WEBHOOK_URL', error.message);
    });
    return this.db.write(ctx, async (tx) => {
      const [{ id }] = await tx.query<[{ id: string }]>(
        `INSERT INTO webhook_endpoints (url, events, secret) VALUES ($1, $2, $3) RETURNING id`,
        [dto.url, dto.events, secret],
      );
      const endpoint = await tx.findOneByOrFail(WebhookEndpoint, { id });
      await this.audit.record(tx, ctx, {
        action: 'webhook_endpoint.create',
        entityId: id,
        after: endpoint,
      });
      return { ...endpoint, secret };
    });
  }

  update(
    ctx: RequestContext,
    id: string,
    { isActive }: UpdateWebhookEndpointDto,
  ): Promise<WebhookEndpoint> {
    return this.db.write(ctx, async (tx) => {
      const before = await lock(tx, id);
      await tx.update(WebhookEndpoint, id, { isActive });
      const after = await tx.findOneByOrFail(WebhookEndpoint, { id });
      await this.audit.record(tx, ctx, {
        action: 'webhook_endpoint.update',
        entityId: id,
        before,
        after,
      });
      return after;
    });
  }

  /**
   * The old secret stops working at once. Until the receiver has the new one it refuses what we
   * send, and the retries bridge that gap.
   */
  rotateSecret(ctx: RequestContext, id: string): Promise<WebhookEndpointWithSecretDto> {
    const secret = newSecret();
    return this.db.write(ctx, async (tx) => {
      await lock(tx, id);
      await tx.query(`UPDATE webhook_endpoints SET secret = $2, updated_at = now() WHERE id = $1`, [
        id,
        secret,
      ]);
      await this.audit.record(tx, ctx, {
        action: 'webhook_endpoint.rotate_secret',
        entityId: id,
      });
      return { ...(await tx.findOneByOrFail(WebhookEndpoint, { id })), secret };
    });
  }
}

async function lock(tx: Tx, id: string): Promise<WebhookEndpoint> {
  const endpoint = await tx.findOne(WebhookEndpoint, {
    where: { id },
    lock: { mode: 'pessimistic_write' },
  });
  if (!endpoint) throw Problem.notFound('Webhook endpoint', id);
  return endpoint;
}
