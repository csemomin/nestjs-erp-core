import { Problem } from './problem.js';

/** Exact total of quantity times price. Refuses totals that a JSON number cannot hold exactly. */
export function documentTotal(lines: { quantity: number; unitPriceMinor: number }[]): number {
  const total = lines.reduce(
    (sum, line) => sum + BigInt(line.quantity) * BigInt(line.unitPriceMinor),
    0n,
  );
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw Problem.unprocessable('AMOUNT_TOO_LARGE', 'The total amount is too large to record');
  }
  return Number(total);
}
