import { PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { MAX_QUANTITY } from '../common/limits.js';
import { PageQuery } from '../common/pagination.js';

export class CreateProductDto {
  /**
   * Unique among live products. Upper case letters, digits and hyphens.
   * @example LMP-0420
   */
  @Matches(/^[A-Z0-9-]{2,40}$/)
  sku: string;

  /** @example Folding work lamp */
  @IsString()
  @Length(1, 200)
  name: string;

  /** @example piece */
  @IsString()
  @Length(1, 20)
  unit: string;

  /** @example 25 */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_QUANTITY)
  reorderLevel?: number;
}

export class UpdateProductDto extends PartialType(CreateProductDto) {}

const SORTS = ['sku', 'name', 'createdAt'] as const;
export type ProductSort = (typeof SORTS)[number];

export class ProductQueryDto extends PageQuery {
  /** Part of the SKU or name. */
  @IsOptional()
  @IsString()
  @Length(1, 100)
  search?: string;

  @IsOptional()
  @IsIn(SORTS)
  sort?: ProductSort;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc';

  /** Also list deleted products. */
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  includeDeleted?: boolean;
}
