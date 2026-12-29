import { IsDateString, IsIn, IsOptional, IsUUID } from 'class-validator';
import { PageQuery } from '../common/pagination.js';
import type { AccountType } from './account.entity.js';
import { JournalEntry } from './journal.entity.js';

const SOURCE_TYPES = [
  'stock_issue',
  'stock_transfer',
  'stock_adjustment',
  'goods_receipt',
] as const;

export class JournalQueryDto extends PageQuery {
  @IsOptional()
  @IsIn(SOURCE_TYPES)
  sourceType?: (typeof SOURCE_TYPES)[number];

  /** The operation or document that caused the entry. */
  @IsOptional()
  @IsUUID()
  sourceId?: string;

  /** Only entries that touch this account. */
  @IsOptional()
  @IsUUID()
  accountId?: string;

  /** @example 2026-12-01 */
  @IsOptional()
  @IsDateString({ strict: true })
  from?: string;

  /** @example 2026-12-31 */
  @IsOptional()
  @IsDateString({ strict: true })
  to?: string;
}

export class JournalLineDto {
  accountId: string;
  accountCode: string;
  accountName: string;
  warehouseId: string | null;
  warehouseCode: string | null;
  debitMinor: number;
  creditMinor: number;
}

export class JournalEntryDto extends JournalEntry {
  lines: JournalLineDto[];
}

export class TrialBalanceRowDto {
  accountId: string;
  code: string;
  name: string;
  type: AccountType;
  debitMinor: number;
  creditMinor: number;
  /** Debit minus credit. */
  balanceMinor: number;
}

export class TrialBalanceDto {
  rows: TrialBalanceRowDto[];
  totalDebitMinor: number;
  totalCreditMinor: number;
}

export class StockReconciliationRowDto {
  warehouseId: string;
  warehouseCode: string;
  /** What the stock rows say. */
  stockValueMinor: number;
  /** What the inventory account says. */
  ledgerValueMinor: number;
  /** Anything but zero is a bug. */
  differenceMinor: number;
}
