import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Length, Matches } from 'class-validator';
import { PERMISSIONS, type Permission } from '../rbac/permissions.js';

export class LoginDto {
  /**
   * Company to sign in to.
   * @example larkfield
   */
  @Matches(/^[a-z0-9-]{2,40}$/)
  tenant: string;

  /** @example admin@larkfield.example */
  @IsEmail()
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  email: string;

  /** @example demo-password */
  @IsString()
  @Length(1, 200)
  password: string;
}

export class RefreshDto {
  @IsString()
  @Length(43, 43)
  refreshToken: string;
}

export class TokenPairDto {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  /** Lifetime of the access token in seconds. */
  expiresIn: number;
}

export class MeDto {
  id: string;
  name: string;
  email: string;
  tenant: string;
  /** ISO 4217 code all amounts are in. */
  currency: string;
  roles: string[];

  @ApiProperty({ enum: PERMISSIONS, enumName: 'Permission', isArray: true })
  permissions: Permission[];

  /** True when this installation refuses every change, as a public demo does. */
  readOnly: boolean;
}
