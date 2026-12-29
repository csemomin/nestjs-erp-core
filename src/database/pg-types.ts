import pg from 'pg';

const INT8_OID = 20;
const DATE_OID = 1082;

/**
 * PostgreSQL bigint arrives as a string by default. Money (minor units) and quantities are stored
 * as bigint, and request limits keep them inside the safe integer range, so parse them to number
 * and fail loudly rather than lose precision if a value ever falls outside it.
 */
export function parseInt8(value: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new RangeError(`bigint ${value} is outside the safe integer range`);
  }
  return parsed;
}

export function registerPgTypes(): void {
  pg.types.setTypeParser(INT8_OID, parseInt8);
  // Keep calendar dates as YYYY-MM-DD; a JS Date would shift them by the server time zone.
  pg.types.setTypeParser(DATE_OID, (value) => value);
}
