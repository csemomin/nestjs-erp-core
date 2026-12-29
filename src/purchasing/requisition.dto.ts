import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { ApprovalStepDto } from '../approvals/approval.dto.js';
import { MAX_LINES, MAX_QUANTITY, MAX_UNIT_PRICE_MINOR } from '../common/limits.js';
import { PageQuery } from '../common/pagination.js';
import { Requisition } from './requisition.entity.js';
import { REQUISITION_STATUSES, type RequisitionStatus } from './status.js';

export class CreateRequisitionLineDto {
  @IsUUID()
  productId: string;

  /** @example 40 */
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity: number;

  /** @example 1850 */
  @IsInt()
  @Min(0)
  @Max(MAX_UNIT_PRICE_MINOR)
  estimatedUnitPriceMinor: number;
}

export class CreateRequisitionDto {
  /** @example Restock before the spring sale */
  @IsString()
  @Length(1, 500)
  purpose: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => CreateRequisitionLineDto)
  lines: CreateRequisitionLineDto[];
}

export class RequisitionQueryDto extends PageQuery {
  @IsOptional()
  @IsIn(REQUISITION_STATUSES)
  status?: RequisitionStatus;

  /** Only documents whose next approval is mine to give. */
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  awaitingMe?: boolean;
}

export class RequisitionLineDto {
  id: string;
  lineNo: number;
  productId: string;
  sku: string;
  productName: string;
  quantity: number;
  estimatedUnitPriceMinor: number;
  orderedQuantity: number;
}

export class RequisitionDetailDto extends Requisition {
  lines: RequisitionLineDto[];
  approvals: ApprovalStepDto[];
}
