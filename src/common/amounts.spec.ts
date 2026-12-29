import { describe, expect, it } from 'vitest';
import { documentTotal } from './amounts.js';
import { MAX_QUANTITY, MAX_UNIT_PRICE_MINOR } from './limits.js';

describe('documentTotal', () => {
  it('adds up the lines', () => {
    const lines = [
      { quantity: 3, unitPriceMinor: 199 },
      { quantity: 1, unitPriceMinor: 1 },
    ];
    expect(documentTotal(lines)).toBe(598);
  });

  it('is exact for the largest line the API accepts and refuses an unsafe total', () => {
    const largest = { quantity: MAX_QUANTITY, unitPriceMinor: MAX_UNIT_PRICE_MINOR };
    expect(documentTotal([largest])).toBe(1e15);
    expect(() => documentTotal(Array.from({ length: 10 }, () => largest))).toThrow(/too large/);
  });
});
