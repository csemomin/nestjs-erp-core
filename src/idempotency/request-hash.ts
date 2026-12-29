import { createHash } from 'node:crypto';

/** Same operation and same content give the same hash, whatever order the JSON keys came in. */
export function requestHash(operation: string, payload: unknown): string {
  return createHash('sha256')
    .update(`${operation}\n${canonical(payload)}`)
    .digest('hex');
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_, nested: unknown) =>
    nested && typeof nested === 'object' && !Array.isArray(nested)
      ? Object.fromEntries(Object.entries(nested).sort(([a], [b]) => (a < b ? -1 : 1)))
      : nested,
  );
}
