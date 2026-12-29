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
  NotEquals,
  ValidateNested,
} from 'class-validator';
import { MAX_LINES, MAX_QUANTITY, MAX_UNIT_PRICE_MINOR } from '../common/limits.js';
import { PageQuery } from '../common/pagination.js';
import { StockMovement } from './stock-movement.entity.js';

export class StockLineDto {
  @IsUUID()
  productId: string;

  /**
   * Whole number of the product's unit.
   * @example 5
   */
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity: number;
}

abstract class StockOperationDto {
  /** Shown in the stock history. */
  @IsOptional()
  @IsString()
  @Length(1, 500)
  note?: string;
}

export class IssueStockDto extends StockOperationDto {
  @IsUUID()
  warehouseId: string;

  @IsIn(['SALE', 'INTERNAL_USE'])
  reason: 'SALE' | 'INTERNAL_USE';

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => StockLineDto)
  lines: StockLineDto[];
}

export class TransferStockDto extends StockOperationDto {
  @IsUUID()
  fromWarehouseId: string;

  @IsUUID()
  toWarehouseId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => StockLineDto)
  lines: StockLineDto[];
}

export class AdjustStockDto extends StockOperationDto {
  @IsUUID()
  warehouseId: string;

  @IsUUID()
  productId: string;

  @IsIn(['OPENING_BALANCE', 'COUNT_CORRECTION', 'DAMAGE'])
  reason: 'OPENING_BALANCE' | 'COUNT_CORRECTION' | 'DAMAGE';

  /**
   * Positive to add stock, negative to remove it.
   * @example 40
   */
  @IsInt()
  @Min(-MAX_QUANTITY)
  @Max(MAX_QUANTITY)
  @NotEquals(0)
  quantityChange: number;

  /**
   * Cost of one unit in minor units, for stock being added. Defaults to the current average.
   * @example 1250
   */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_UNIT_PRICE_MINOR)
  unitCostMinor?: number;
}

export class StockOperationResultDto {
  operationId: string;
  movements: StockMovement[];
}

export class StockQueryDto extends PageQuery {
  /** Part of the SKU or product name. */
  @IsOptional()
  @IsString()
  @Length(1, 100)
  search?: string;

  @IsOptional()
  @IsUUID()
  productId?: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  /** Only rows at or below the product's reorder level. */
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  lowStock?: boolean;
}

export class StockLevelDto {
  productId: string;
  sku: string;
  productName: string;
  unit: string;
  warehouseId: string;
  warehouseCode: string;
  quantity: number;
  reorderLevel: number;
  /** Total value of this row in minor units. */
  valueMinor: number;
  /** Rounded average cost of one unit, or null when the shelf is empty. */
  averageCostMinor: number | null;
}

export class MovementQueryDto extends PageQuery {
  @IsOptional()
  @IsUUID()
  productId?: string;

  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @IsOptional()
  @IsUUID()
  operationId?: string;
}
