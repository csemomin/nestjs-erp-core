import { describe, expect, it } from 'vitest';
import {
  assertPurchaseOrderMove,
  assertRequisitionMove,
  PURCHASE_ORDER_STATUSES,
  type PurchaseOrderStatus,
} from './status.js';

const reachable = (from: PurchaseOrderStatus) =>
  PURCHASE_ORDER_STATUSES.filter((to) => {
    try {
      assertPurchaseOrderMove(from, to);
      return true;
    } catch {
      return false;
    }
  });

describe('document status', () => {
  it('only lets an approved order receive goods', () => {
    const receivable = PURCHASE_ORDER_STATUSES.filter((from) =>
      reachable(from).includes('RECEIVED'),
    );
    expect(receivable).toEqual(['APPROVED', 'PARTIALLY_RECEIVED']);
  });

  it('cannot cancel an order once goods have arrived', () => {
    expect(reachable('PARTIALLY_RECEIVED')).not.toContain('CANCELLED');
  });

  it('treats rejected, received and cancelled as final', () => {
    for (const status of ['REJECTED', 'RECEIVED', 'CANCELLED'] as const) {
      expect(reachable(status)).toEqual([]);
    }
  });

  it('cannot skip approval of a requisition', () => {
    expect(() => assertRequisitionMove('DRAFT', 'APPROVED')).toThrow(/cannot become/);
    expect(() => assertRequisitionMove('PENDING_APPROVAL', 'APPROVED')).not.toThrow();
  });
});
