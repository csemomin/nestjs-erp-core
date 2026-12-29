import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { Problem } from '../common/problem.js';
import type { RequestContext } from '../tenancy/request-context.js';
import { TenantDb } from '../tenancy/tenant-db.js';
import { Authorizer } from './authorizer.js';
import type { CreateRoleDto, UpdateRoleDto } from './rbac.dto.js';
import { Role, UserRole } from './role.entity.js';

@Injectable()
export class RolesService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    private readonly authorizer: Authorizer,
  ) {}

  list(ctx: RequestContext): Promise<Role[]> {
    return this.db.read(ctx, (tx) => tx.find(Role, { order: { name: 'ASC' } }));
  }

  create(ctx: RequestContext, dto: CreateRoleDto): Promise<Role> {
    return this.db.write(ctx, async (tx) => {
      const role = await tx.save(tx.create(Role, { ...dto, isSystem: false }));
      await this.audit.record(tx, ctx, { action: 'role.create', entityId: role.id, after: role });
      return role;
    });
  }

  async update(ctx: RequestContext, id: string, dto: UpdateRoleDto): Promise<Role> {
    const { role, holders } = await this.db.write(ctx, async (tx) => {
      const before = await tx.findOne(Role, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!before) throw Problem.notFound('Role', id);
      if (before.isSystem) {
        throw Problem.conflict('SYSTEM_ROLE', 'This role cannot be changed');
      }
      const role = await tx.save(Role, {
        ...before,
        name: dto.name ?? before.name,
        permissions: dto.permissions ?? before.permissions,
      });
      await this.audit.record(tx, ctx, {
        action: 'role.update',
        entityId: id,
        before,
        after: role,
      });
      return { role, holders: await tx.findBy(UserRole, { roleId: id }) };
    });
    await this.authorizer.forget(
      ctx.tenantId,
      holders.map((holder) => holder.userId),
    );
    return role;
  }
}
