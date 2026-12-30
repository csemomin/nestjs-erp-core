import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { shareLockReferences } from '../common/find-live.js';
import { Problem } from '../common/problem.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { postingsForStock } from '../ledger/posting-rules.js';
import { Product } from '../products/product.entity.js';
import type { RequestContext } from '../tenancy/request-context.js';
import type { Tx } from '../tenancy/tenant-db.js';
import { Warehouse } from '../warehouses/warehouse.entity.js';
import { Outbox } from '../webhooks/outbox.js';
import type {
  AdjustStockDto,
  IssueStockDto,
  StockLineDto,
  StockOperationResultDto,
  TransferStockDto,
} from './inventory.dto.js';
import { type Operation, StockBook, type StockKey } from './stock-book.js';
import type { OperationType, StockMovement } from './stock-movement.entity.js';

export interface Delivery {
  receiptId: string;
  warehouseId: string;
  note: string;
  lines: { productId: string; quantity: number; valueMinor: number }[];
}

/** Stock operations. Each one is all or nothing: one short line rolls back the whole request. */
@Injectable()
export class InventoryService {
  constructor(
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly outbox: Outbox,
  ) {}

  async issue(tx: Tx, ctx: RequestContext, dto: IssueStockDto): Promise<StockOperationResultDto> {
    const operation = newOperation('stock_issue', dto.reason, dto.note);
    const keys = dto.lines.map(({ productId }) => ({ productId, warehouseId: dto.warehouseId }));
    const book = await this.openBook(tx, ctx, operation, keys);

    const movements: StockMovement[] = [];
    for (const [index, line] of dto.lines.entries()) {
      movements.push(await book.moveOut(keys[index]!, line.quantity));
    }
    return this.finish(tx, ctx, operation, movements);
  }

  async transfer(
    tx: Tx,
    ctx: RequestContext,
    dto: TransferStockDto,
  ): Promise<StockOperationResultDto> {
    if (dto.fromWarehouseId === dto.toWarehouseId) {
      throw Problem.unprocessable('SAME_WAREHOUSE', 'Pick two different warehouses');
    }
    const from = ({ productId }: StockLineDto) => ({ productId, warehouseId: dto.fromWarehouseId });
    const to = ({ productId }: StockLineDto) => ({ productId, warehouseId: dto.toWarehouseId });
    const operation = newOperation('stock_transfer', 'TRANSFER', dto.note);
    const book = await this.openBook(tx, ctx, operation, [
      ...dto.lines.map(from),
      ...dto.lines.map(to),
    ]);

    const movements: StockMovement[] = [];
    for (const line of dto.lines) {
      const out = await book.moveOut(from(line), line.quantity);
      // The goods arrive at exactly the value they left with.
      movements.push(out, await book.moveIn(to(line), line.quantity, -out.valueMinor));
    }
    return this.finish(tx, ctx, operation, movements);
  }

  async adjust(tx: Tx, ctx: RequestContext, dto: AdjustStockDto): Promise<StockOperationResultDto> {
    const key = { productId: dto.productId, warehouseId: dto.warehouseId };
    const operation = newOperation('stock_adjustment', dto.reason, dto.note);
    const book = await this.openBook(tx, ctx, operation, [key]);
    const movement = await this.adjustBook(book, key, dto);
    await this.outbox.publish(tx, 'stock.adjusted', {
      operationId: operation.id,
      ...key,
      reason: dto.reason,
      quantityChange: movement.quantity,
      balanceQuantity: movement.balanceQuantity,
    });
    return this.finish(tx, ctx, operation, [movement]);
  }

  /** Called by purchasing, in the transaction that books the delivery. */
  async receive(tx: Tx, ctx: RequestContext, delivery: Delivery): Promise<void> {
    const operation: Operation = {
      type: 'goods_receipt',
      id: delivery.receiptId,
      reason: 'PURCHASE',
      note: delivery.note,
    };
    const { warehouseId, lines } = delivery;
    const keys = lines.map(({ productId }) => ({ productId, warehouseId }));
    const book = await this.openBook(tx, ctx, operation, keys);
    const movements: StockMovement[] = [];
    for (const [index, line] of lines.entries()) {
      movements.push(await book.moveIn(keys[index]!, line.quantity, line.valueMinor));
    }
    await this.finish(tx, ctx, operation, movements);
  }

  private adjustBook(
    book: StockBook,
    key: StockKey,
    { quantityChange, unitCostMinor }: AdjustStockDto,
  ): Promise<StockMovement> {
    if (quantityChange < 0) return book.moveOut(key, -quantityChange);
    const unitCost = unitCostMinor ?? book.averageCost(key);
    if (unitCost === null) {
      throw Problem.unprocessable(
        'UNIT_COST_REQUIRED',
        'Send unitCostMinor: there is no stock to take an average cost from',
      );
    }
    return book.moveIn(key, quantityChange, quantityChange * unitCost);
  }

  private async openBook(
    tx: Tx,
    ctx: RequestContext,
    operation: Operation,
    keys: StockKey[],
  ): Promise<StockBook> {
    // Share locks stop a product or warehouse from being deleted while stock moves on it.
    await shareLockReferences(
      tx,
      Product,
      'Product',
      keys.map((key) => key.productId),
    );
    await shareLockReferences(
      tx,
      Warehouse,
      'Warehouse',
      keys.map((key) => key.warehouseId),
    );
    return StockBook.open(tx, ctx, operation, keys);
  }

  private async finish(
    tx: Tx,
    ctx: RequestContext,
    operation: Operation,
    movements: StockMovement[],
  ): Promise<StockOperationResultDto> {
    const { type, id, reason, note } = operation;
    await this.ledger.post(
      tx,
      ctx,
      { type, id, memo: note ?? reason },
      postingsForStock(reason, movements),
    );
    const result = { operationId: id, movements };
    await this.audit.record(tx, ctx, {
      action: `${type}.create`,
      entityId: id,
      after: result,
    });
    return result;
  }
}

function newOperation(type: OperationType, reason: Operation['reason'], note?: string): Operation {
  return { type, id: randomUUID(), reason, note };
}
