import { Problem } from '../common/problem.js';

export const REQUISITION_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'ORDERED',
] as const;
export type RequisitionStatus = (typeof REQUISITION_STATUSES)[number];

export const PURCHASE_ORDER_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED',
] as const;
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number];

/** An approved requisition goes back from ORDERED when one of its orders is rejected or cancelled. */
const REQUISITION_MOVES: Record<RequisitionStatus, readonly RequisitionStatus[]> = {
  DRAFT: ['PENDING_APPROVAL'],
  PENDING_APPROVAL: ['APPROVED', 'REJECTED'],
  APPROVED: ['ORDERED'],
  REJECTED: [],
  ORDERED: ['APPROVED'],
};

/** Once goods have arrived an order can only be received further. */
const PURCHASE_ORDER_MOVES: Record<PurchaseOrderStatus, readonly PurchaseOrderStatus[]> = {
  DRAFT: ['PENDING_APPROVAL', 'CANCELLED'],
  PENDING_APPROVAL: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED'],
  REJECTED: [],
  PARTIALLY_RECEIVED: ['PARTIALLY_RECEIVED', 'RECEIVED'],
  RECEIVED: [],
  CANCELLED: [],
};

export function assertRequisitionMove(from: RequisitionStatus, to: RequisitionStatus): void {
  assertMove(REQUISITION_MOVES[from], from, to);
}

/**
 * ORDERED to APPROVED is a legal move, but only for giving quantities back. A person who approves
 * needs a requisition that waits for a decision.
 */
export function assertRequisitionDecision(
  status: RequisitionStatus,
  decision: 'APPROVED' | 'REJECTED',
): void {
  assertMove(status === 'PENDING_APPROVAL' ? [decision] : [], status, decision);
}

export function assertPurchaseOrderMove(from: PurchaseOrderStatus, to: PurchaseOrderStatus): void {
  assertMove(PURCHASE_ORDER_MOVES[from], from, to);
}

function assertMove(allowed: readonly string[], from: string, to: string): void {
  if (!allowed.includes(to)) {
    throw Problem.conflict('INVALID_STATUS', `A document that is ${from} cannot become ${to}`, {
      currentStatus: from,
    });
  }
}
