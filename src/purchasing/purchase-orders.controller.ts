import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ApproveDto, RejectDto } from '../approvals/approval.dto.js';
import { RequirePermission } from '../auth/access.js';
import { type Page, PageOf } from '../common/pagination.js';
import { Idempotency, type IdempotencyHandle, Idempotent } from '../idempotency/idempotency.js';
import { IdempotentRunner } from '../idempotency/idempotent-runner.js';
import { Ctx, type RequestContext } from '../tenancy/request-context.js';
import {
  CreatePurchaseOrderDto,
  GoodsReceiptResultDto,
  PurchaseOrderDetailDto,
  PurchaseOrderQueryDto,
  PurchaseOrderSummaryDto,
  ReceiveGoodsDto,
} from './purchase-order.dto.js';
import { PurchaseOrdersService } from './purchase-orders.service.js';

@ApiTags('Purchase orders')
@Controller('purchase-orders')
export class PurchaseOrdersController {
  constructor(
    private readonly orders: PurchaseOrdersService,
    private readonly runner: IdempotentRunner,
  ) {}

  /** List purchase orders, newest first. */
  @RequirePermission('purchase_order:read')
  @Get()
  @ApiOkResponse({ type: PageOf(PurchaseOrderSummaryDto) })
  list(
    @Ctx() ctx: RequestContext,
    @Query() query: PurchaseOrderQueryDto,
  ): Promise<Page<PurchaseOrderSummaryDto>> {
    return this.orders.list(ctx, query);
  }

  /** One order with its lines, approvals and receipts. */
  @RequirePermission('purchase_order:read')
  @Get(':id')
  get(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PurchaseOrderDetailDto> {
    return this.orders.get(ctx, id);
  }

  /** Order goods from an approved requisition, all of it or a part. Starts as a draft. */
  @RequirePermission('purchase_order:create')
  @Idempotent()
  @Post()
  create(
    @Ctx() ctx: RequestContext,
    @Idempotency() key: IdempotencyHandle,
    @Body() dto: CreatePurchaseOrderDto,
  ): Promise<PurchaseOrderDetailDto> {
    return this.runner.run(ctx, key, 'purchase_order.create', dto, (tx) =>
      this.orders.create(tx, ctx, dto),
    );
  }

  /** Send a draft for approval. The amount decides which steps it needs. */
  @RequirePermission('purchase_order:create')
  @Post(':id/submit')
  @HttpCode(HttpStatus.OK)
  submit(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PurchaseOrderDetailDto> {
    return this.orders.submit(ctx, id);
  }

  /** Approve the current step. */
  @RequirePermission('purchase_order:approve')
  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  approve(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveDto,
  ): Promise<PurchaseOrderDetailDto> {
    return this.orders.decide(ctx, id, 'APPROVED', dto.comment);
  }

  /** Reject the order, with a reason. Its quantities go back to the requisition. */
  @RequirePermission('purchase_order:approve')
  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  reject(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectDto,
  ): Promise<PurchaseOrderDetailDto> {
    return this.orders.decide(ctx, id, 'REJECTED', dto.comment);
  }

  /** Cancel an order that has not received any goods yet. */
  @RequirePermission('purchase_order:create')
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PurchaseOrderDetailDto> {
    return this.orders.cancel(ctx, id);
  }

  /** Book a delivery into the order's warehouse. Partial deliveries are fine. */
  @RequirePermission('goods_receipt:create')
  @Idempotent()
  @Post(':id/receipts')
  receive(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Idempotency() key: IdempotencyHandle,
    @Body() dto: ReceiveGoodsDto,
  ): Promise<GoodsReceiptResultDto> {
    return this.runner.run(ctx, key, `purchase_order.receive:${id}`, dto, (tx) =>
      this.orders.receive(tx, ctx, id, dto),
    );
  }
}
