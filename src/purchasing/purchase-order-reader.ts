import { Injectable } from '@nestjs/common';
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { ApprovalsService, awaitsUser } from '../approvals/approvals.service.js';
import { type Page, paginateRaw } from '../common/pagination.js';
import { Problem } from '../common/problem.js';
import type { RequestContext } from '../tenancy/request-context.js';
import type { Tx } from '../tenancy/tenant-db.js';
import { GoodsReceipt } from './goods-receipt.entity.js';
import type {
  PurchaseOrderDetailDto,
  PurchaseOrderLineDto,
  PurchaseOrderQueryDto,
  PurchaseOrderSummaryDto,
} from './purchase-order.dto.js';

@Injectable()
export class PurchaseOrderReader {
  constructor(private readonly approvals: ApprovalsService) {}

  page(
    tx: Tx,
    ctx: RequestContext,
    query: PurchaseOrderQueryDto,
  ): Promise<Page<PurchaseOrderSummaryDto>> {
    const orders = this.summaries(tx).orderBy('o.id', 'DESC');
    const { status, supplierId, awaitingMe } = query;
    if (status) orders.andWhere('o.status = :status', { status });
    if (supplierId) orders.andWhere('o.supplier_id = :supplierId', { supplierId });
    if (awaitingMe) {
      orders
        .andWhere(`o.status = 'PENDING_APPROVAL'`)
        .andWhere(awaitsUser('o.id', 'o.created_by'), { userId: ctx.userId });
    }
    return paginateRaw<PurchaseOrderSummaryDto>(tx, orders, query);
  }

  async detail(tx: Tx, id: string): Promise<PurchaseOrderDetailDto> {
    const summary = await this.summaries(tx)
      .where('o.id = :id', { id })
      .getRawOne<PurchaseOrderSummaryDto>();
    if (!summary) throw Problem.notFound('Purchase order', id);
    const lines = await tx.query<PurchaseOrderLineDto[]>(
      `SELECT l.id, l.line_no AS "lineNo", l.requisition_line_id AS "requisitionLineId",
              p.id AS "productId", p.sku, p.name AS "productName", l.quantity,
              l.unit_price_minor AS "unitPriceMinor", l.received_quantity AS "receivedQuantity"
         FROM purchase_order_lines l JOIN products p ON p.id = l.product_id
        WHERE l.purchase_order_id = $1 ORDER BY l.line_no`,
      [id],
    );
    const receipts = await tx.find(GoodsReceipt, {
      where: { purchaseOrderId: id },
      order: { id: 'ASC' },
    });
    return { ...summary, lines, receipts, approvals: await this.approvals.steps(tx, id) };
  }

  private summaries(tx: Tx): SelectQueryBuilder<ObjectLiteral> {
    return tx
      .createQueryBuilder()
      .select('o.id', 'id')
      .addSelect('o.number', 'number')
      .addSelect('o.status', 'status')
      .addSelect('o.requisition_id', 'requisitionId')
      .addSelect('o.supplier_id', 'supplierId')
      .addSelect('s.name', 'supplierName')
      .addSelect('o.warehouse_id', 'warehouseId')
      .addSelect('w.code', 'warehouseCode')
      .addSelect('o.total_minor', 'totalMinor')
      .addSelect('o.created_by', 'createdBy')
      .addSelect('u.name', 'createdByName')
      .addSelect('o.created_at', 'createdAt')
      .addSelect('o.updated_at', 'updatedAt')
      .from('purchase_orders', 'o')
      .innerJoin('suppliers', 's', 's.id = o.supplier_id')
      .innerJoin('warehouses', 'w', 'w.id = o.warehouse_id')
      .innerJoin('users', 'u', 'u.id = o.created_by');
  }
}
