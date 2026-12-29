import { Problem } from '../common/problem.js';
import type { Tx } from '../tenancy/tenant-db.js';

const CONDITION = {
  supplier: 'o.supplier_id = $1',
  warehouse: 'o.warehouse_id = $1',
  product:
    'EXISTS (SELECT 1 FROM purchase_order_lines l WHERE l.purchase_order_id = o.id AND l.product_id = $1)',
} as const;

/** A record that an open order points to cannot be deleted: its goods could not be received. */
export async function assertNoOpenOrders(
  tx: Tx,
  kind: keyof typeof CONDITION,
  id: string,
): Promise<void> {
  const [order] = await tx.query<{ number: string }[]>(
    `SELECT o.number FROM purchase_orders o
      WHERE o.status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PARTIALLY_RECEIVED')
        AND ${CONDITION[kind]}
      ORDER BY o.id LIMIT 1`,
    [id],
  );
  if (order) {
    throw Problem.conflict('ON_OPEN_ORDER', `Purchase order ${order.number} is still open`, {
      purchaseOrder: order.number,
    });
  }
}
