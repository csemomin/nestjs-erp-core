import { Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { Problem } from '../common/problem.js';
import { Role } from '../rbac/role.entity.js';
import type { RequestContext } from '../tenancy/request-context.js';
import { TenantDb, type Tx } from '../tenancy/tenant-db.js';
import type { ReplaceApprovalRulesDto } from './approval.dto.js';
import { ApprovalRule, type DocumentType } from './approval.entity.js';

@Injectable()
export class ApprovalRulesService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  list(ctx: RequestContext): Promise<ApprovalRule[]> {
    return this.db.read(ctx, (tx) =>
      tx.find(ApprovalRule, { order: { documentType: 'ASC', stepNo: 'ASC' } }),
    );
  }

  replace(
    ctx: RequestContext,
    documentType: DocumentType,
    dto: ReplaceApprovalRulesDto,
  ): Promise<ApprovalRule[]> {
    if (dto.steps[0]!.minAmountMinor !== 0) {
      throw Problem.unprocessable(
        'FIRST_STEP_MUST_COVER_ALL',
        'The first step must start at 0, so that every document needs at least one approval',
      );
    }
    return this.db.write(ctx, async (tx) => {
      await assertRolesExist(
        tx,
        dto.steps.map((step) => step.roleId),
      );
      const order = { stepNo: 'ASC' } as const;
      const before = await tx.find(ApprovalRule, { where: { documentType }, order });
      await tx.delete(ApprovalRule, { documentType });
      await tx.insert(
        ApprovalRule,
        dto.steps.map((step, index) => ({ ...step, documentType, stepNo: index + 1 })),
      );
      const after = await tx.find(ApprovalRule, { where: { documentType }, order });
      await this.audit.record(tx, ctx, {
        action: 'approval_rule.replace',
        entityId: ctx.tenantId,
        before: { documentType, steps: before },
        after: { documentType, steps: after },
      });
      return after;
    });
  }
}

async function assertRolesExist(tx: Tx, roleIds: string[]): Promise<void> {
  const wanted = [...new Set(roleIds)];
  const found = await tx.countBy(Role, { id: In(wanted) });
  if (found !== wanted.length) {
    throw Problem.unprocessable('UNKNOWN_REFERENCE', 'Role does not exist');
  }
}
