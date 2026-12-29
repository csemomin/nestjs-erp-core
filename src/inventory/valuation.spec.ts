import { describe, expect, it } from 'vitest';
import { add, averageCostMinor, type Holding, remove } from './valuation.js';

const EMPTY: Holding = { quantity: 0, valueMinor: 0 };

describe('weighted average valuation', () => {
  it('blends the cost of two receipts', () => {
    const holding = add(add(EMPTY, 10, 1_000), 10, 2_000);
    expect(averageCostMinor(holding)).toBe(150);
    expect(remove(holding, 5).removedValueMinor).toBe(750);
  });

  it('gives the last unit the rounding remainder', () => {
    let holding = add(EMPTY, 3, 100);
    const taken: number[] = [];
    while (holding.quantity > 0) {
      const { left, removedValueMinor } = remove(holding, 1);
      taken.push(removedValueMinor);
      holding = left;
    }
    expect(taken).toEqual([33, 34, 33]);
    expect(holding).toEqual(EMPTY);
  });

  it('never creates or loses a cent over a long random history', () => {
    let seed = 42;
    const random = (max: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
      return (seed % max) + 1;
    };
    let holding = EMPTY;
    let valueIn = 0;
    let valueOut = 0;
    for (let i = 0; i < 5_000; i++) {
      if (holding.quantity === 0 || random(2) === 1) {
        const value = random(1_000_000);
        holding = add(holding, random(500), value);
        valueIn += value;
      } else {
        const { left, removedValueMinor } = remove(holding, random(holding.quantity));
        holding = left;
        valueOut += removedValueMinor;
      }
      expect(holding.valueMinor).toBeGreaterThanOrEqual(0);
      if (holding.quantity === 0) expect(holding.valueMinor).toBe(0);
    }
    expect(valueIn - valueOut).toBe(holding.valueMinor);
  });

  it('stays exact where floating point would not', () => {
    const holding = add(EMPTY, 999_999, 999_999_999_999_999);
    const { left, removedValueMinor } = remove(holding, 333_333);
    expect(left.valueMinor + removedValueMinor).toBe(999_999_999_999_999);
    expect(removedValueMinor).toBe(333_333_333_333_333);
  });

  it('refuses to remove more than there is, or nothing', () => {
    expect(() => remove({ quantity: 2, valueMinor: 10 }, 3)).toThrow(RangeError);
    expect(() => remove({ quantity: 2, valueMinor: 10 }, 0)).toThrow(RangeError);
    expect(() => add(EMPTY, 1.5, 10)).toThrow(RangeError);
  });
});
