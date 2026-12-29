import { ApiProperty, OmitType, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
} from 'class-validator';
import { PageQuery } from '../common/pagination.js';
import { PERMISSIONS, type Permission } from './permissions.js';

export class CreateRoleDto {
  /** @example Night shift lead */
  @IsString()
  @Length(1, 100)
  name: string;

  @ApiProperty({ enum: PERMISSIONS, enumName: 'Permission', isArray: true })
  @IsArray()
  @ArrayUnique()
  @IsIn(PERMISSIONS, { each: true })
  permissions: Permission[];
}

export class UpdateRoleDto extends PartialType(CreateRoleDto) {}

export class CreateUserDto {
  /** @example nina@larkfield.example */
  @IsEmail()
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  email: string;

  /** @example Nina Night */
  @IsString()
  @Length(1, 200)
  name: string;

  /** First password. At least 12 characters. */
  @IsString()
  @Length(12, 200)
  password: string;

  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  roleIds: string[];
}

export class UpdateUserDto extends PartialType(
  OmitType(CreateUserDto, ['email', 'password'] as const),
) {
  /** False signs the user out everywhere, from the next request on. */
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UserQueryDto extends PageQuery {
  /** Part of the name or email. */
  @IsOptional()
  @IsString()
  @Length(1, 100)
  search?: string;
}

export class UserRoleDto {
  id: string;
  name: string;
}

export class UserDto {
  id: string;
  email: string;
  name: string;
  isActive: boolean;
  createdAt: Date;
  roles: UserRoleDto[];
}
