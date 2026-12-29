import { PartialType } from '@nestjs/swagger';
import { IsOptional, IsString, Length, Matches } from 'class-validator';
import { PageQuery } from '../common/pagination.js';

export class CreateWarehouseDto {
  /**
   * Unique among live warehouses.
   * @example DOCK
   */
  @Matches(/^[A-Z0-9-]{2,20}$/)
  code: string;

  /** @example Dockside distribution centre */
  @IsString()
  @Length(1, 200)
  name: string;
}

export class UpdateWarehouseDto extends PartialType(CreateWarehouseDto) {}

export class WarehouseQueryDto extends PageQuery {
  /** Part of the code or name. */
  @IsOptional()
  @IsString()
  @Length(1, 100)
  search?: string;
}
