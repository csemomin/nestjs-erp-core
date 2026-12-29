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
  CreateRequisitionDto,
  RequisitionDetailDto,
  RequisitionQueryDto,
} from './requisition.dto.js';
import { Requisition } from './requisition.entity.js';
import { RequisitionsService } from './requisitions.service.js';

@ApiTags('Requisitions')
@Controller('requisitions')
export class RequisitionsController {
  constructor(
    private readonly requisitions: RequisitionsService,
    private readonly runner: IdempotentRunner,
  ) {}

  /** List requisitions, newest first. */
  @RequirePermission('requisition:read')
  @Get()
  @ApiOkResponse({ type: PageOf(Requisition) })
  list(
    @Ctx() ctx: RequestContext,
    @Query() query: RequisitionQueryDto,
  ): Promise<Page<Requisition>> {
    return this.requisitions.list(ctx, query);
  }

  /** One requisition with its lines and approvals. */
  @RequirePermission('requisition:read')
  @Get(':id')
  get(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<RequisitionDetailDto> {
    return this.requisitions.get(ctx, id);
  }

  /** Ask for goods. Starts as a draft. */
  @RequirePermission('requisition:create')
  @Idempotent()
  @Post()
  create(
    @Ctx() ctx: RequestContext,
    @Idempotency() key: IdempotencyHandle,
    @Body() dto: CreateRequisitionDto,
  ): Promise<RequisitionDetailDto> {
    return this.runner.run(ctx, key, 'requisition.create', dto, (tx) =>
      this.requisitions.create(tx, ctx, dto),
    );
  }

  /** Send a draft for approval. */
  @RequirePermission('requisition:create')
  @Post(':id/submit')
  @HttpCode(HttpStatus.OK)
  submit(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<RequisitionDetailDto> {
    return this.requisitions.submit(ctx, id);
  }

  /** Approve the current step. */
  @RequirePermission('requisition:approve')
  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  approve(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveDto,
  ): Promise<RequisitionDetailDto> {
    return this.requisitions.decide(ctx, id, 'APPROVED', dto.comment);
  }

  /** Reject the requisition, with a reason. */
  @RequirePermission('requisition:approve')
  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  reject(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectDto,
  ): Promise<RequisitionDetailDto> {
    return this.requisitions.decide(ctx, id, 'REJECTED', dto.comment);
  }
}
