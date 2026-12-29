import { describe, expect, it } from 'vitest';
import { parseInt8 } from './pg-types.js';

describe('parseInt8', () => {
  it('parses values inside the safe range', () => {
    expect(parseInt8('9007199254740991')).toBe(Number.MAX_SAFE_INTEGER);
    expect(parseInt8('-42')).toBe(-42);
  });

  it('refuses to lose precision', () => {
    expect(() => parseInt8('9007199254740993')).toThrow(RangeError);
  });
});
