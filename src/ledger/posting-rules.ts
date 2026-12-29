import type { MovementReason } from '../inventory/stock-movement.entity.js';
import type { SystemAccount } from './account.entity.js';

/** Positive is a debit, negative is a credit. One signed number cannot be both or neither. */
export interface Posting {
  account: SystemAccount;
  warehouseId: string | null;
  amountMinor: number;
}

/** The other side of the inventory account, by why the stock moved. */
const COUNTERPART: Record<Exclude<MovementReason, 'TRANSFER'>, SystemAccount> = {
  PURCHASE: 'GOODS_RECEIVED_NOT_INVOICED',
  OPENING_BALANCE: 'OPENING_BALANCE',
  SALE: 'COST_OF_GOODS_SOLD',
  INTERNAL_USE: 'INTERNAL_USE',
  COUNT_CORRECTION: 'STOCK_DIFFERENCE',
  DAMAGE: 'STOCK_WRITE_OFF',
};

/**
 * Turns the movements of one stock operation into journal postings. Inventory is posted per
 * warehouse, so the ledger can be compared with the stock of each one. A transfer has inventory
 * on both sides. Returns nothing when no value moved.
 */
export function postingsForStock(
  reason: MovementReason,
  movements: { warehouseId: string; valueMinor: number }[],
): Posting[] {
  const perWarehouse = new Map<string, number>();
  for (const { warehouseId, valueMinor } of movements) {
    perWarehouse.set(warehouseId, (perWarehouse.get(warehouseId) ?? 0) + valueMinor);
  }
  const postings: Posting[] = [...perWarehouse].map(([warehouseId, amountMinor]) => ({
    account: 'INVENTORY',
    warehouseId,
    amountMinor,
  }));
  if (reason !== 'TRANSFER') {
    const total = postings.reduce((sum, posting) => sum + posting.amountMinor, 0);
    postings.push({ account: COUNTERPART[reason], warehouseId: null, amountMinor: -total });
  }
  return postings.filter((posting) => posting.amountMinor !== 0);
}
