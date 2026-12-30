import { Injectable } from '@nestjs/common';
import { ApprovalsService } from '../approvals/approvals.service.js';
import { AuditService } from '../audit/audit.service.js';
import { documentTotal } from '../common/amounts.js';
import { shareLockReferences } from '../common/find-live.js';
import type { Page } from '../common/pagination.js';
import { Problem } from '../common/problem.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { Product } from '../products/product.entity.js';
import type { RequestContext } from '../tenancy/request-context.js';
import { TenantDb, type Tx } from '../tenancy/tenant-db.js';
import { Warehouse } from '../warehouses/warehouse.entity.js';
import { Outbox } from '../webhooks/outbox.js';
import { nextDocumentNumber } from './document-number.js';
import { GoodsReceipt, GoodsReceiptLine } from './goods-receipt.entity.js';
import { lockDocument } from './lock-document.js';
import type {
  CreatePurchaseOrderDto,
  GoodsReceiptResultDto,
  PurchaseOrderDetailDto,
  PurchaseOrderQueryDto,
  PurchaseOrderSummaryDto,
  ReceiveGoodsDto,
} from './purchase-order.dto.js';
import { PurchaseOrder, PurchaseOrderLine } from './purchase-order.entity.js';
import { PurchaseOrderReader } from './purchase-order-reader.js';
import { allocate, release } from './requisition-allocation.js';
import { assertPurchaseOrderMove, type PurchaseOrderStatus } from './status.js';
import { Supplier } from './supplier.entity.js';

@Injectable()
export class PurchaseOrdersService {
  constructor(
    private readonly db: TenantDb,
    private readonly reader: PurchaseOrderReader,
    private readonly approvals: ApprovalsService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
    private readonly outbox: Outbox,
  ) {}

  list(ctx: RequestContext, query: PurchaseOrderQueryDto): Promise<Page<PurchaseOrderSummaryDto>> {
    return this.db.read(ctx, (tx) => this.reader.page(tx, ctx, query));
  }

  get(ctx: RequestContext, id: string): Promise<PurchaseOrderDetailDto> {
    return this.db.read(ctx, (tx) => this.reader.detail(tx, id));
  }

  async create(
    tx: Tx,
    ctx: RequestContext,
    dto: CreatePurchaseOrderDto,
  ): Promise<PurchaseOrderDetailDto> {
    const requisitionLines = await allocate(tx, dto.requisitionId, dto.lines);
    await shareLockReferences(
      tx,
      Product,
      'Product',
      [...requisitionLines.values()].map((line) => line.productId),
    );
    await shareLockReferences(tx, Supplier, 'Supplier', [dto.supplierId]);
    await shareLockReferences(tx, Warehouse, 'Warehouse', [dto.warehouseId]);

    const order = await tx.save(
      tx.create(PurchaseOrder, {
        status: 'DRAFT',
        requisitionId: dto.requisitionId,
        supplierId: dto.supplierId,
        warehouseId: dto.warehouseId,
        totalMinor: documentTotal(dto.lines),
        createdBy: ctx.userId,
        number: await nextDocumentNumber(tx, 'PO'),
      }),
    );
    await tx.insert(
      PurchaseOrderLine,
      dto.lines.map((line, index) => ({
        ...line,
        purchaseOrderId: order.id,
        lineNo: index + 1,
        productId: requisitionLines.get(line.requisitionLineId)!.productId,
      })),
    );
    const detail = await this.reader.detail(tx, order.id);
    await this.audit.record(tx, ctx, {
      action: 'purchase_order.create',
      entityId: order.id,
      after: detail,
    });
    return detail;
  }

  submit(ctx: RequestContext, id: string): Promise<PurchaseOrderDetailDto> {
    return this.db.write(ctx, async (tx) => {
      const order = await this.lock(tx, id);
      assertPurchaseOrderMove(order.status, 'PENDING_APPROVAL');
      await this.approvals.start(tx, 'purchase_order', id, order.totalMinor);
      return this.move(tx, ctx, order, 'PENDING_APPROVAL', 'submit');
    });
  }

  decide(
    ctx: RequestContext,
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    comment?: string,
  ): Promise<PurchaseOrderDetailDto> {
    return this.db.write(ctx, async (tx) => {
      const order = await this.lock(tx, id);
      assertPurchaseOrderMove(order.status, decision);
      const outcome = await this.approvals.decide(
        tx,
        ctx,
        { type: 'purchase_order', id, authorId: order.createdBy },
        decision,
        comment,
      );
      if (outcome === 'REJECTED') await release(tx, order.requisitionId, id);
      if (outcome === 'APPROVED') {
        const { number, supplierId, warehouseId, totalMinor } = order;
        await this.outbox.publish(tx, 'purchase_order.approved', {
          purchaseOrderId: id,
          number,
          supplierId,
          warehouseId,
          totalMinor,
        });
      }
      const next = outcome === 'NEEDS_NEXT_STEP' ? order.status : outcome;
      return this.move(tx, ctx, order, next, decision === 'APPROVED' ? 'approve' : 'reject');
    });
  }

  cancel(ctx: RequestContext, id: string): Promise<PurchaseOrderDetailDto> {
    return this.db.write(ctx, async (tx) => {
      const order = await this.lock(tx, id);
      assertPurchaseOrderMove(order.status, 'CANCELLED');
      await release(tx, order.requisitionId, id);
      return this.move(tx, ctx, order, 'CANCELLED', 'cancel');
    });
  }

  /** Order, stock, ledger, audit log and outbox change together, or not at all. */
  async receive(
    tx: Tx,
    ctx: RequestContext,
    id: string,
    dto: ReceiveGoodsDto,
  ): Promise<GoodsReceiptResultDto> {
    const order = await this.lock(tx, id);
    assertPurchaseOrderMove(order.status, 'RECEIVED');

    const orderLines = await tx.findBy(PurchaseOrderLine, { purchaseOrderId: id });
    const accepted = dto.lines.map(({ purchaseOrderLineId, quantity }) => {
      const line = orderLines.find((candidate) => candidate.id === purchaseOrderLineId);
      if (!line) {
        throw Problem.unprocessable('UNKNOWN_REFERENCE', 'The line is not on this order', {
          missing: [purchaseOrderLineId],
        });
      }
      const open = line.quantity - line.receivedQuantity;
      if (quantity > open) {
        throw Problem.conflict('EXCEEDS_ORDER', 'This is more than is still to be delivered', {
          purchaseOrderLineId,
          delivered: quantity,
          open,
        });
      }
      line.receivedQuantity += quantity;
      return { line, quantity, valueMinor: quantity * line.unitPriceMinor };
    });
    await tx.save(accepted.map(({ line }) => line));

    const receipt = await tx.save(
      tx.create(GoodsReceipt, {
        purchaseOrderId: id,
        deliveryNote: dto.deliveryNote ?? null,
        receivedBy: ctx.userId,
        number: await nextDocumentNumber(tx, 'GR'),
      }),
    );
    await tx.insert(
      GoodsReceiptLine,
      accepted.map(({ line, quantity, valueMinor }) => ({
        goodsReceiptId: receipt.id,
        purchaseOrderLineId: line.id,
        quantity,
        valueMinor,
      })),
    );
    const lines = accepted.map(({ line, quantity, valueMinor }) => ({
      productId: line.productId,
      quantity,
      valueMinor,
    }));
    await this.inventory.receive(tx, ctx, {
      receiptId: receipt.id,
      warehouseId: order.warehouseId,
      note: `${receipt.number} for ${order.number}`,
      lines,
    });
    await this.outbox.publish(tx, 'goods_receipt.posted', {
      goodsReceiptId: receipt.id,
      number: receipt.number,
      purchaseOrderId: id,
      purchaseOrderNumber: order.number,
      warehouseId: order.warehouseId,
      lines,
    });
    const complete = orderLines.every((line) => line.receivedQuantity === line.quantity);
    const purchaseOrder = await this.move(
      tx,
      ctx,
      order,
      complete ? 'RECEIVED' : 'PARTIALLY_RECEIVED',
      'receive',
    );
    return { receipt, purchaseOrder };
  }

  private lock(tx: Tx, id: string): Promise<PurchaseOrder> {
    return lockDocument(tx, PurchaseOrder, 'Purchase order', id);
  }

  private async move(
    tx: Tx,
    ctx: RequestContext,
    order: PurchaseOrder,
    to: PurchaseOrderStatus,
    verb: string,
  ): Promise<PurchaseOrderDetailDto> {
    if (order.status !== to) await tx.update(PurchaseOrder, order.id, { status: to });
    const detail = await this.reader.detail(tx, order.id);
    await this.audit.record(tx, ctx, {
      action: `purchase_order.${verb}`,
      entityId: order.id,
      before: { status: order.status },
      after: { status: to, approvals: detail.approvals, lines: detail.lines },
    });
    return detail;
  }
}
