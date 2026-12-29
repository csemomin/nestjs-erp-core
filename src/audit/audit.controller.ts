import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../auth/access.js';
import { type Page, PageOf, paginate } from '../common/pagination.js';
import { Ctx, type RequestContext } from '../tenancy/request-context.js';
import { TenantDb } from '../tenancy/tenant-db.js';
import { AuditQueryDto } from './audit.dto.js';
import { AuditLog } from './audit-log.entity.js';

@ApiTags('Audit log')
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly db: TenantDb) {}

  /** Who changed what, newest first. */
  @RequirePermission('audit:read')
  @Get()
  @ApiOkResponse({ type: PageOf(AuditLog) })
  list(@Ctx() ctx: RequestContext, @Query() query: AuditQueryDto): Promise<Page<AuditLog>> {
    return this.db.read(ctx, (tx) => {
      const logs = tx.createQueryBuilder(AuditLog, 'log').orderBy('log.id', 'DESC');
      const { entityType, entityId, actorId } = query;
      if (entityType) logs.andWhere('log.entityType = :entityType', { entityType });
      if (entityId) logs.andWhere('log.entityId = :entityId', { entityId });
      if (actorId) logs.andWhere('log.actorId = :actorId', { actorId });
      return paginate(logs, query);
    });
  }
}
