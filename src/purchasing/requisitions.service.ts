import { Injectable } from '@nestjs/common';
import { ApprovalsService, awaitsUser } from '../approvals/approvals.service.js';
import { AuditService } from '../audit/audit.service.js';
import { documentTotal } from '../common/amounts.js';
import { shareLockReferences } from '../common/find-live.js';
import { type Page, paginate } from '../common/pagination.js';
import { Problem } from '../common/problem.js';
import { Product } from '../products/product.entity.js';
import type { RequestContext } from '../tenancy/request-context.js';
import { TenantDb, type Tx } from '../tenancy/tenant-db.js';
import { nextDocumentNumber } from './document-number.js';
import { lockDocument } from './lock-document.js';
import type {
  CreateRequisitionDto,
  RequisitionDetailDto,
  RequisitionLineDto,
  RequisitionQueryDto,
} from './requisition.dto.js';
import { Requisition, RequisitionLine } from './requisition.entity.js';
import {
  assertRequisitionDecision,
  assertRequisitionMove,
  type RequisitionStatus,
} from './status.js';

@Injectable()
export class RequisitionsService {
  constructor(
    private readonly db: TenantDb,
    private readonly approvals: ApprovalsService,
    private readonly audit: AuditService,
  ) {}

  list(ctx: RequestContext, query: RequisitionQueryDto): Promise<Page<Requisition>> {
    return this.db.read(ctx, (tx) => {
      const requisitions = tx
        .createQueryBuilder(Requisition, 'requisition')
        .orderBy('requisition.id', 'DESC');
      const { status, awaitingMe } = query;
      if (status) requisitions.andWhere('requisition.status = :status', { status });
      if (awaitingMe) {
        requisitions
          .andWhere(`requisition.status = 'PENDING_APPROVAL'`)
          .andWhere(awaitsUser('requisition.id', 'requisition.requested_by'), {
            userId: ctx.userId,
          });
      }
      return paginate(requisitions, query);
    });
  }

  get(ctx: RequestContext, id: string): Promise<RequisitionDetailDto> {
    return this.db.read(ctx, (tx) => this.detail(tx, id));
  }

  async create(
    tx: Tx,
    ctx: RequestContext,
    dto: CreateRequisitionDto,
  ): Promise<RequisitionDetailDto> {
    await shareLockReferences(
      tx,
      Product,
      'Product',
      dto.lines.map((line) => line.productId),
    );
    const requisition = await tx.save(
      tx.create(Requisition, {
        status: 'DRAFT',
        purpose: dto.purpose,
        estimatedTotalMinor: documentTotal(
          dto.lines.map((line) => ({
            quantity: line.quantity,
            unitPriceMinor: line.estimatedUnitPriceMinor,
          })),
        ),
        requestedBy: ctx.userId,
        number: await nextDocumentNumber(tx, 'PR'),
      }),
    );
    await tx.insert(
      RequisitionLine,
      dto.lines.map((line, index) => ({
        ...line,
        requisitionId: requisition.id,
        lineNo: index + 1,
      })),
    );
    const detail = await this.detail(tx, requisition.id);
    await this.audit.record(tx, ctx, {
      action: 'requisition.create',
      entityId: requisition.id,
      after: detail,
    });
    return detail;
  }

  submit(ctx: RequestContext, id: string): Promise<RequisitionDetailDto> {
    return this.db.write(ctx, async (tx) => {
      const requisition = await lockDocument(tx, Requisition, 'Requisition', id);
      if (requisition.requestedBy !== ctx.userId) {
        throw Problem.forbidden('NOT_YOUR_DOCUMENT', 'Only the requester can submit it');
      }
      const detail = await this.move(tx, ctx, requisition, 'PENDING_APPROVAL', 'submit', () =>
        this.approvals.start(tx, 'requisition', id, requisition.estimatedTotalMinor),
      );
      return detail;
    });
  }

  decide(
    ctx: RequestContext,
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    comment?: string,
  ): Promise<RequisitionDetailDto> {
    return this.db.write(ctx, async (tx) => {
      const requisition = await lockDocument(tx, Requisition, 'Requisition', id);
      assertRequisitionDecision(requisition.status, decision);
      const outcome = await this.approvals.decide(
        tx,
        ctx,
        { type: 'requisition', id, authorId: requisition.requestedBy },
        decision,
        comment,
      );
      const verb = decision === 'APPROVED' ? 'approve' : 'reject';
      const next = outcome === 'NEEDS_NEXT_STEP' ? requisition.status : outcome;
      return this.move(tx, ctx, requisition, next, verb);
    });
  }

  private async move(
    tx: Tx,
    ctx: RequestContext,
    requisition: Requisition,
    to: RequisitionStatus,
    verb: string,
    effect?: () => Promise<void>,
  ): Promise<RequisitionDetailDto> {
    const from = requisition.status;
    if (from !== to) {
      assertRequisitionMove(from, to);
      await tx.update(Requisition, requisition.id, { status: to });
    }
    await effect?.();
    const detail = await this.detail(tx, requisition.id);
    await this.audit.record(tx, ctx, {
      action: `requisition.${verb}`,
      entityId: requisition.id,
      before: { status: from },
      after: { status: to, approvals: detail.approvals },
    });
    return detail;
  }

  private async detail(tx: Tx, id: string): Promise<RequisitionDetailDto> {
    const requisition = await tx.findOneBy(Requisition, { id });
    if (!requisition) throw Problem.notFound('Requisition', id);
    const lines = await tx.query<RequisitionLineDto[]>(
      `SELECT l.id, l.line_no AS "lineNo", p.id AS "productId", p.sku, p.name AS "productName",
              l.quantity, l.estimated_unit_price_minor AS "estimatedUnitPriceMinor",
              l.ordered_quantity AS "orderedQuantity"
         FROM requisition_lines l JOIN products p ON p.id = l.product_id
        WHERE l.requisition_id = $1 ORDER BY l.line_no`,
      [id],
    );
    return { ...requisition, lines, approvals: await this.approvals.steps(tx, id) };
  }
}
