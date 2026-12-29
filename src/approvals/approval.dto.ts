import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import type { ApprovalStepStatus } from './approval.entity.js';

export class ApproveDto {
  @IsOptional()
  @IsString()
  @Length(1, 500)
  comment?: string;
}

export class RejectDto {
  /** The requester sees this, so it is required. */
  @IsString()
  @Length(1, 500)
  comment: string;
}

export class ApprovalStepDto {
  stepNo: number;
  roleId: string;
  roleName: string;
  status: ApprovalStepStatus;
  decidedBy: string | null;
  decidedByName: string | null;
  decidedAt: Date | null;
  comment: string | null;
}

export class ApprovalRuleStepDto {
  /**
   * The step applies to documents of this amount or more. The first step must start at 0.
   * @example 0
   */
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  minAmountMinor: number;

  @IsUUID()
  roleId: string;
}

export class ReplaceApprovalRulesDto {
  /** In the order in which they must decide. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => ApprovalRuleStepDto)
  steps: ApprovalRuleStepDto[];
}
