import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../auth/access.js';
import { type Page, PageOf } from '../common/pagination.js';
import { Idempotency, type IdempotencyHandle, Idempotent } from '../idempotency/idempotency.js';
import { IdempotentRunner } from '../idempotency/idempotent-runner.js';
import { Ctx, type RequestContext } from '../tenancy/request-context.js';
import {
  AdjustStockDto,
  IssueStockDto,
  MovementQueryDto,
  StockLevelDto,
  StockOperationResultDto,
  StockQueryDto,
  TransferStockDto,
} from './inventory.dto.js';
import { InventoryService } from './inventory.service.js';
import { StockMovement } from './stock-movement.entity.js';
import { StockQueriesService } from './stock-queries.service.js';

@ApiTags('Stock')
@Controller('stock')
export class InventoryController {
  constructor(
    private readonly inventory: InventoryService,
    private readonly queries: StockQueriesService,
    private readonly runner: IdempotentRunner,
  ) {}

  /** Stock on hand per product and warehouse. */
  @RequirePermission('stock:read')
  @Get()
  @ApiOkResponse({ type: PageOf(StockLevelDto) })
  levels(@Ctx() ctx: RequestContext, @Query() query: StockQueryDto): Promise<Page<StockLevelDto>> {
    return this.queries.levels(ctx, query);
  }

  /** Stock history, newest first. */
  @RequirePermission('stock:read')
  @Get('movements')
  @ApiOkResponse({ type: PageOf(StockMovement) })
  movements(
    @Ctx() ctx: RequestContext,
    @Query() query: MovementQueryDto,
  ): Promise<Page<StockMovement>> {
    return this.queries.movements(ctx, query);
  }

  /** Take stock out for a sale or internal use. All lines go out, or none. */
  @RequirePermission('stock:issue')
  @Idempotent()
  @Post('issues')
  issue(
    @Ctx() ctx: RequestContext,
    @Idempotency() key: IdempotencyHandle,
    @Body() dto: IssueStockDto,
  ): Promise<StockOperationResultDto> {
    return this.runner.run(ctx, key, 'stock.issue', dto, (tx) =>
      this.inventory.issue(tx, ctx, dto),
    );
  }

  /** Move stock between two warehouses at its current value. */
  @RequirePermission('stock:transfer')
  @Idempotent()
  @Post('transfers')
  transfer(
    @Ctx() ctx: RequestContext,
    @Idempotency() key: IdempotencyHandle,
    @Body() dto: TransferStockDto,
  ): Promise<StockOperationResultDto> {
    return this.runner.run(ctx, key, 'stock.transfer', dto, (tx) =>
      this.inventory.transfer(tx, ctx, dto),
    );
  }

  /** Correct the recorded stock: opening balance, count difference or damage. */
  @RequirePermission('stock:adjust')
  @Idempotent()
  @Post('adjustments')
  adjust(
    @Ctx() ctx: RequestContext,
    @Idempotency() key: IdempotencyHandle,
    @Body() dto: AdjustStockDto,
  ): Promise<StockOperationResultDto> {
    return this.runner.run(ctx, key, 'stock.adjust', dto, (tx) =>
      this.inventory.adjust(tx, ctx, dto),
    );
  }
}
