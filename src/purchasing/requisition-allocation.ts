import { In } from 'typeorm';
import { Problem } from '../common/problem.js';
import type { Tx } from '../tenancy/tenant-db.js';
import { lockDocument } from './lock-document.js';
import { PurchaseOrderLine } from './purchase-order.entity.js';
import { Requisition, RequisitionLine } from './requisition.entity.js';

export interface Allocation {
  requisitionLineId: string;
  quantity: number;
}

/**
 * Takes quantities of an approved requisition for a new order. The requisition is locked, so two
 * buyers cannot both order the last open quantity.
 */
export async function allocate(
  tx: Tx,
  requisitionId: string,
  allocations: Allocation[],
): Promise<Map<string, RequisitionLine>> {
  const requisition = await lockDocument(tx, Requisition, 'Requisition', requisitionId);
  if (requisition.status !== 'APPROVED') {
    throw Problem.conflict('INVALID_STATUS', 'Only an approved requisition can be ordered', {
      currentStatus: requisition.status,
    });
  }
  const found = await tx.findBy(RequisitionLine, {
    requisitionId,
    id: In(allocations.map((allocation) => allocation.requisitionLineId)),
  });
  const lines = new Map(found.map((line) => [line.id, line]));
  for (const { requisitionLineId, quantity } of allocations) {
    const line = lines.get(requisitionLineId);
    if (!line) {
      throw Problem.unprocessable('UNKNOWN_REFERENCE', 'The line is not on this requisition', {
        missing: [requisitionLineId],
      });
    }
    const open = line.quantity - line.orderedQuantity;
    if (quantity > open) {
      throw Problem.conflict('EXCEEDS_REQUISITION', 'This is more than was approved', {
        requisitionLineId,
        requested: quantity,
        open,
      });
    }
    await tx.increment(RequisitionLine, { id: line.id }, 'orderedQuantity', quantity);
  }
  await syncStatus(tx, requisitionId);
  return lines;
}

/** Gives the quantities back when an order is rejected or cancelled. */
export async function release(tx: Tx, requisitionId: string, orderId: string): Promise<void> {
  await lockDocument(tx, Requisition, 'Requisition', requisitionId);
  for (const line of await tx.findBy(PurchaseOrderLine, { purchaseOrderId: orderId })) {
    await tx.decrement(
      RequisitionLine,
      { id: line.requisitionLineId },
      'orderedQuantity',
      line.quantity,
    );
  }
  await syncStatus(tx, requisitionId);
}

async function syncStatus(tx: Tx, requisitionId: string): Promise<void> {
  const [{ open }] = await tx.query<[{ open: boolean }]>(
    `SELECT EXISTS (SELECT 1 FROM requisition_lines
                     WHERE requisition_id = $1 AND ordered_quantity < quantity) AS open`,
    [requisitionId],
  );
  await tx.update(Requisition, requisitionId, { status: open ? 'APPROVED' : 'ORDERED' });
}
