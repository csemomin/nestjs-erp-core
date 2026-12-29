/**
 * Weighted average costing without rounding drift.
 *
 * A stock row keeps its total value instead of a unit cost. An issue takes a proportional,
 * rounded share of that value, and the last unit takes whatever is left. Every cent that went in
 * comes out, so the ledger and the stock value can be compared for exact equality.
 */
export interface Holding {
  quantity: number;
  valueMinor: number;
}

export function add(holding: Holding, quantity: number, valueMinor: number): Holding {
  assertPositive(quantity);
  return {
    quantity: holding.quantity + quantity,
    valueMinor: holding.valueMinor + valueMinor,
  };
}

export function remove(
  holding: Holding,
  quantity: number,
): { left: Holding; removedValueMinor: number } {
  assertPositive(quantity);
  if (quantity > holding.quantity) {
    throw new RangeError(`Cannot remove ${quantity} of ${holding.quantity}`);
  }
  const removedValueMinor = proportion(holding.valueMinor, quantity, holding.quantity);
  return {
    left: {
      quantity: holding.quantity - quantity,
      valueMinor: holding.valueMinor - removedValueMinor,
    },
    removedValueMinor,
  };
}

/** For display only. Nothing is ever calculated from the rounded average. */
export function averageCostMinor({ quantity, valueMinor }: Holding): number | null {
  return quantity === 0 ? null : proportion(valueMinor, 1, quantity);
}

/** total * part / whole, rounded half up. BigInt because the product can pass 2^53. */
function proportion(total: number, part: number, whole: number): number {
  const divisor = BigInt(whole);
  return Number((BigInt(total) * BigInt(part) * 2n + divisor) / (divisor * 2n));
}

function assertPositive(quantity: number): void {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    throw new RangeError(`Quantity must be a positive whole number, got ${quantity}`);
  }
}
