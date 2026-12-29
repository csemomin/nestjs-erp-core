import { describe, expect, it } from 'vitest';
import { requestHash } from './request-hash.js';

describe('requestHash', () => {
  it('ignores key order at every depth', () => {
    const a = requestHash('stock.issue', { note: 'x', lines: [{ sku: 'A', quantity: 1 }] });
    const b = requestHash('stock.issue', { lines: [{ quantity: 1, sku: 'A' }], note: 'x' });
    expect(a).toBe(b);
  });

  it('changes with the operation, the values and the line order', () => {
    const base = requestHash('stock.issue', { lines: [1, 2] });
    expect(requestHash('stock.transfer', { lines: [1, 2] })).not.toBe(base);
    expect(requestHash('stock.issue', { lines: [1, 3] })).not.toBe(base);
    expect(requestHash('stock.issue', { lines: [2, 1] })).not.toBe(base);
  });
});
