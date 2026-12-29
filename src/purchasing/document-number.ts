import type { Tx } from '../tenancy/tenant-db.js';

/**
 * Next number in a gapless series such as PO-000042. The counter row stays locked until commit, so
 * creating documents of one kind runs one at a time per tenant. Take the number last, to keep that
 * short. Journals and movements use a plain sequence instead: they are busier and may have gaps.
 */
export async function nextDocumentNumber(tx: Tx, prefix: 'PR' | 'PO' | 'GR'): Promise<string> {
  const [row] = await tx.query<[{ last_number: number }]>(
    `INSERT INTO document_counters (prefix, last_number) VALUES ($1, 1)
     ON CONFLICT (tenant_id, prefix)
       DO UPDATE SET last_number = document_counters.last_number + 1
     RETURNING last_number`,
    [prefix],
  );
  return `${prefix}-${String(row.last_number).padStart(6, '0')}`;
}
