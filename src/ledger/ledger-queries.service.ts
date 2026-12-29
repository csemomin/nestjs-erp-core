import { Injectable } from '@nestjs/common';
import { type Page, paginate } from '../common/pagination.js';
import type { RequestContext } from '../tenancy/request-context.js';
import { TenantDb } from '../tenancy/tenant-db.js';
import { Account } from './account.entity.js';
import { JournalEntry, JournalLine } from './journal.entity.js';
import type {
  JournalEntryDto,
  JournalLineDto,
  JournalQueryDto,
  StockReconciliationRowDto,
  TrialBalanceDto,
  TrialBalanceRowDto,
} from './ledger.dto.js';

@Injectable()
export class LedgerQueriesService {
  constructor(private readonly db: TenantDb) {}

  accounts(ctx: RequestContext): Promise<Account[]> {
    return this.db.read(ctx, (tx) => tx.find(Account, { order: { code: 'ASC' } }));
  }

  entries(ctx: RequestContext, query: JournalQueryDto): Promise<Page<JournalEntryDto>> {
    return this.db.read(ctx, async (tx) => {
      const entries = tx.createQueryBuilder(JournalEntry, 'entry').orderBy('entry.seq', 'DESC');
      const { sourceType, sourceId, accountId, from, to } = query;
      if (sourceType) entries.andWhere('entry.sourceType = :sourceType', { sourceType });
      if (sourceId) entries.andWhere('entry.sourceId = :sourceId', { sourceId });
      if (from) entries.andWhere('entry.entryDate >= :from', { from });
      if (to) entries.andWhere('entry.entryDate <= :to', { to });
      if (accountId) {
        const touching = entries
          .subQuery()
          .select('line.entry_id')
          .from(JournalLine, 'line')
          .where('line.account_id = :accountId')
          .getQuery();
        entries.andWhere(`entry.id IN ${touching}`, { accountId });
      }
      const page = await paginate(entries, query);

      const lines = await tx.query<(JournalLineDto & { entryId: string })[]>(
        `SELECT l.entry_id AS "entryId", a.id AS "accountId", a.code AS "accountCode",
                a.name AS "accountName", w.id AS "warehouseId", w.code AS "warehouseCode",
                l.debit_minor AS "debitMinor", l.credit_minor AS "creditMinor"
           FROM journal_lines l
           JOIN accounts a ON a.id = l.account_id
           LEFT JOIN warehouses w ON w.id = l.warehouse_id
          WHERE l.entry_id = ANY($1)
          ORDER BY l.line_no`,
        [page.data.map((entry) => entry.id)],
      );
      const linesOf = Map.groupBy(lines, (line) => line.entryId);
      return {
        ...page,
        data: page.data.map((entry) => ({
          ...entry,
          lines: (linesOf.get(entry.id) ?? []).map(({ entryId: _, ...line }) => line),
        })),
      };
    });
  }

  trialBalance(ctx: RequestContext): Promise<TrialBalanceDto> {
    return this.db.read(ctx, async (tx) => {
      const rows = await tx.query<TrialBalanceRowDto[]>(
        `SELECT a.id AS "accountId", a.code, a.name, a.type,
                coalesce(sum(l.debit_minor), 0)::bigint AS "debitMinor",
                coalesce(sum(l.credit_minor), 0)::bigint AS "creditMinor",
                coalesce(sum(l.debit_minor - l.credit_minor), 0)::bigint AS "balanceMinor"
           FROM accounts a LEFT JOIN journal_lines l ON l.account_id = a.id
          GROUP BY a.id ORDER BY a.code`,
      );
      return {
        rows,
        totalDebitMinor: rows.reduce((sum, row) => sum + row.debitMinor, 0),
        totalCreditMinor: rows.reduce((sum, row) => sum + row.creditMinor, 0),
      };
    });
  }

  /** Two independent records of the same thing: stock rows on one side, the ledger on the other. */
  stockReconciliation(ctx: RequestContext): Promise<StockReconciliationRowDto[]> {
    return this.db.read(ctx, (tx) =>
      tx.query<StockReconciliationRowDto[]>(
        `WITH stock AS (
           SELECT warehouse_id, sum(value_minor)::bigint AS value FROM stock_levels GROUP BY 1
         ), ledger AS (
           SELECT l.warehouse_id, sum(l.debit_minor - l.credit_minor)::bigint AS value
             FROM journal_lines l JOIN accounts a ON a.id = l.account_id
            WHERE a.system_key = 'INVENTORY' GROUP BY 1
         )
         SELECT w.id AS "warehouseId", w.code AS "warehouseCode",
                coalesce(s.value, 0) AS "stockValueMinor",
                coalesce(l.value, 0) AS "ledgerValueMinor",
                coalesce(s.value, 0) - coalesce(l.value, 0) AS "differenceMinor"
           FROM warehouses w
           LEFT JOIN stock s ON s.warehouse_id = w.id
           LEFT JOIN ledger l ON l.warehouse_id = w.id
          ORDER BY w.code`,
      ),
    );
  }
}
