import { Body, Controller, Get, Param, ParseEnumPipe, Put } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../auth/access.js';
import { Ctx, type RequestContext } from '../tenancy/request-context.js';
import { ReplaceApprovalRulesDto } from './approval.dto.js';
import { ApprovalRule, DOCUMENT_TYPES, type DocumentType } from './approval.entity.js';
import { ApprovalRulesService } from './approval-rules.service.js';

const documentTypes = Object.fromEntries(DOCUMENT_TYPES.map((type) => [type, type]));

@ApiTags('Approval rules')
@Controller('approval-rules')
export class ApprovalRulesController {
  constructor(private readonly rules: ApprovalRulesService) {}

  /** Who has to approve what, and from which amount. */
  @RequirePermission('approval_rule:manage')
  @Get()
  list(@Ctx() ctx: RequestContext): Promise<ApprovalRule[]> {
    return this.rules.list(ctx);
  }

  /** Replace the steps for one document type. Documents already submitted keep their steps. */
  @RequirePermission('approval_rule:manage')
  @Put(':documentType')
  @ApiParam({ name: 'documentType', enum: DOCUMENT_TYPES })
  replace(
    @Ctx() ctx: RequestContext,
    @Param('documentType', new ParseEnumPipe(documentTypes)) documentType: DocumentType,
    @Body() dto: ReplaceApprovalRulesDto,
  ): Promise<ApprovalRule[]> {
    return this.rules.replace(ctx, documentType, dto);
  }
}
