import { Problem } from '../common/problem.js';
import type { RequestContext } from '../tenancy/request-context.js';
import type { Tx } from '../tenancy/tenant-db.js';
import { StockMovement, type MovementReason, type OperationType } from './stock-movement.entity.js';
import { add, averageCostMinor, type Holding, remove } from './valuation.js';

export interface StockKey {
  productId: string;
  warehouseId: string;
}

export interface Operation {
  type: OperationType;
  id: string;
  reason: MovementReason;
  note?: string;
}

/**
 * The only code that changes stock. Opening the book locks every stock row the operation will
 * touch; from then on this transaction is the only one that can read-and-change them, so checking
 * the quantity and writing the new one cannot be interleaved with another request.
 *
 * Rows are always locked in (product, warehouse) order. Two operations over the same rows then
 * queue up instead of deadlocking. See docs/adr/0001-stock-locking.md.
 */
export class StockBook {
  private constructor(
    private readonly tx: Tx,
    private readonly ctx: RequestContext,
    private readonly operation: Operation,
    private readonly holdings: Map<string, Holding>,
  ) {}

  static async open(
    tx: Tx,
    ctx: RequestContext,
    operation: Operation,
    keys: StockKey[],
  ): Promise<StockBook> {
    const products = keys.map((key) => key.productId);
    const warehouses = keys.map((key) => key.warehouseId);

    // A row that does not exist cannot be locked, so make sure each one does.
    await tx.query(
      `INSERT INTO stock_levels (product_id, warehouse_id)
       SELECT DISTINCT * FROM unnest($1::uuid[], $2::uuid[]) AS key (product_id, warehouse_id)
        ORDER BY 1, 2
       ON CONFLICT DO NOTHING`,
      [products, warehouses],
    );
    const rows = await tx.query<
      { product_id: string; warehouse_id: string; quantity: number; value_minor: number }[]
    >(
      `SELECT product_id, warehouse_id, quantity, value_minor
         FROM stock_levels
        WHERE (product_id, warehouse_id) IN (SELECT * FROM unnest($1::uuid[], $2::uuid[]))
        ORDER BY product_id, warehouse_id
          FOR UPDATE`,
      [products, warehouses],
    );
    const holdings = new Map(
      rows.map((row) => [
        mapKey({ productId: row.product_id, warehouseId: row.warehouse_id }),
        { quantity: row.quantity, valueMinor: row.value_minor },
      ]),
    );
    return new StockBook(tx, ctx, operation, holdings);
  }

  /** Average unit cost right now, or null when there is no stock to take an average of. */
  averageCost(key: StockKey): number | null {
    return averageCostMinor(this.holding(key));
  }

  moveIn(key: StockKey, quantity: number, valueMinor: number): Promise<StockMovement> {
    const after = add(this.holding(key), quantity, valueMinor);
    if (!Number.isSafeInteger(after.valueMinor)) {
      throw Problem.unprocessable('AMOUNT_TOO_LARGE', 'The stock value is too large to record');
    }
    return this.write(key, quantity, valueMinor, after);
  }

  moveOut(key: StockKey, quantity: number): Promise<StockMovement> {
    const before = this.holding(key);
    if (quantity > before.quantity) {
      throw Problem.conflict('INSUFFICIENT_STOCK', 'There is not enough stock in this warehouse', {
        ...key,
        requested: quantity,
        available: before.quantity,
      });
    }
    const { left, removedValueMinor } = remove(before, quantity);
    return this.write(key, -quantity, -removedValueMinor, left);
  }

  private holding(key: StockKey): Holding {
    const holding = this.holdings.get(mapKey(key));
    if (!holding) throw new Error(`Stock row ${mapKey(key)} was not locked by this book`);
    return holding;
  }

  private async write(
    key: StockKey,
    quantity: number,
    valueMinor: number,
    after: Holding,
  ): Promise<StockMovement> {
    await this.tx.query(
      `UPDATE stock_levels SET quantity = $3, value_minor = $4, updated_at = now()
        WHERE product_id = $1 AND warehouse_id = $2`,
      [key.productId, key.warehouseId, after.quantity, after.valueMinor],
    );
    const [{ seq }] = await this.tx.query<[{ seq: number }]>(
      `INSERT INTO stock_movements
         (operation_type, operation_id, product_id, warehouse_id, quantity, value_minor,
          balance_quantity, balance_value_minor, reason, note, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING seq`,
      [
        this.operation.type,
        this.operation.id,
        key.productId,
        key.warehouseId,
        quantity,
        valueMinor,
        after.quantity,
        after.valueMinor,
        this.operation.reason,
        this.operation.note ?? null,
        this.ctx.userId,
      ],
    );
    this.holdings.set(mapKey(key), after);
    return this.tx.findOneByOrFail(StockMovement, { seq });
  }
}

const mapKey = (key: StockKey) => `${key.productId}/${key.warehouseId}`;
