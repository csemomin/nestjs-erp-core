/**
 * Request limits that keep all arithmetic exact. The largest document line is
 * MAX_QUANTITY * MAX_UNIT_PRICE_MINOR = 10^15, well inside Number.MAX_SAFE_INTEGER (about 9 * 10^15).
 */
export const MAX_QUANTITY = 1_000_000;
export const MAX_UNIT_PRICE_MINOR = 1_000_000_000;
export const MAX_LINES = 100;
