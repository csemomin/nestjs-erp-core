import { describe, expect, it } from 'vitest';
import { MOVEMENT_REASONS } from '../inventory/stock-movement.entity.js';
import { type Posting, postingsForStock } from './posting-rules.js';

const sum = (postings: Posting[]) => postings.reduce((total, line) => total + line.amountMinor, 0);

describe('postingsForStock', () => {
  it('debits inventory and credits goods received for a purchase', () => {
    expect(postingsForStock('PURCHASE', [{ warehouseId: 'A', valueMinor: 500 }])).toEqual([
      { account: 'INVENTORY', warehouseId: 'A', amountMinor: 500 },
      { account: 'GOODS_RECEIVED_NOT_INVOICED', warehouseId: null, amountMinor: -500 },
    ]);
  });

  it('adds up all lines of a sale into one posting per account', () => {
    const movements = [-300, -200].map((valueMinor) => ({ warehouseId: 'A', valueMinor }));
    expect(postingsForStock('SALE', movements)).toEqual([
      { account: 'INVENTORY', warehouseId: 'A', amountMinor: -500 },
      { account: 'COST_OF_GOODS_SOLD', warehouseId: null, amountMinor: 500 },
    ]);
  });

  it('keeps a transfer inside the inventory account', () => {
    const postings = postingsForStock('TRANSFER', [
      { warehouseId: 'A', valueMinor: -70 },
      { warehouseId: 'B', valueMinor: 70 },
    ]);
    expect(postings).toEqual([
      { account: 'INVENTORY', warehouseId: 'A', amountMinor: -70 },
      { account: 'INVENTORY', warehouseId: 'B', amountMinor: 70 },
    ]);
  });

  it('posts nothing when no value moved', () => {
    expect(postingsForStock('DAMAGE', [{ warehouseId: 'A', valueMinor: 0 }])).toEqual([]);
  });

  it('balances for every reason a movement can have', () => {
    for (const reason of MOVEMENT_REASONS) {
      const movements = [
        { warehouseId: 'A', valueMinor: -123 },
        { warehouseId: 'B', valueMinor: 123 },
      ];
      expect(sum(postingsForStock(reason, movements))).toBe(0);
    }
    expect(sum(postingsForStock('SALE', [{ warehouseId: 'A', valueMinor: -7 }]))).toBe(0);
  });
});
