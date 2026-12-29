import { PartialType } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, Length, Matches } from 'class-validator';
import { PageQuery } from '../common/pagination.js';

export class CreateSupplierDto {
  /**
   * Unique among live suppliers.
   * @example OAKHAM
   */
  @Matches(/^[A-Z0-9-]{2,20}$/)
  code: string;

  /** @example Oakham Fasteners */
  @IsString()
  @Length(1, 200)
  name: string;

  /** @example orders@oakham.example */
  @IsOptional()
  @IsEmail()
  email?: string;
}

export class UpdateSupplierDto extends PartialType(CreateSupplierDto) {}

export class SupplierQueryDto extends PageQuery {
  /** Part of the code or name. */
  @IsOptional()
  @IsString()
  @Length(1, 100)
  search?: string;
}
