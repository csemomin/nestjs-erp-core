import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../auth/access.js';
import { type Page, PageOf } from '../common/pagination.js';
import { Ctx, type RequestContext } from '../tenancy/request-context.js';
import { Account } from './account.entity.js';
import { LedgerQueriesService } from './ledger-queries.service.js';
import {
  JournalEntryDto,
  JournalQueryDto,
  StockReconciliationRowDto,
  TrialBalanceDto,
} from './ledger.dto.js';

/** Read only. Entries are written by the events that cause them, never by hand. */
@ApiTags('Ledger')
@Controller('ledger')
export class LedgerController {
  constructor(private readonly ledger: LedgerQueriesService) {}

  /** The chart of accounts. */
  @RequirePermission('ledger:read')
  @Get('accounts')
  accounts(@Ctx() ctx: RequestContext): Promise<Account[]> {
    return this.ledger.accounts(ctx);
  }

  /** Journal entries with their lines, newest first. */
  @RequirePermission('ledger:read')
  @Get('entries')
  @ApiOkResponse({ type: PageOf(JournalEntryDto) })
  entries(
    @Ctx() ctx: RequestContext,
    @Query() query: JournalQueryDto,
  ): Promise<Page<JournalEntryDto>> {
    return this.ledger.entries(ctx, query);
  }

  /** Totals per account. Debits and credits are always equal. */
  @RequirePermission('ledger:read')
  @Get('trial-balance')
  trialBalance(@Ctx() ctx: RequestContext): Promise<TrialBalanceDto> {
    return this.ledger.trialBalance(ctx);
  }

  /** Stock value next to the inventory account, per warehouse. */
  @RequirePermission('ledger:read')
  @Get('stock-reconciliation')
  stockReconciliation(@Ctx() ctx: RequestContext): Promise<StockReconciliationRowDto[]> {
    return this.ledger.stockReconciliation(ctx);
  }
}
