import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApprovalRule, ApprovalStep } from './approval.entity.js';
import { ApprovalRulesController } from './approval-rules.controller.js';
import { ApprovalRulesService } from './approval-rules.service.js';
import { ApprovalsService } from './approvals.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([ApprovalRule, ApprovalStep])],
  controllers: [ApprovalRulesController],
  providers: [ApprovalsService, ApprovalRulesService],
  exports: [ApprovalsService],
})
export class ApprovalsModule {}
