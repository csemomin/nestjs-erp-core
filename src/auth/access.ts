import { applyDecorators, SetMetadata } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { Permission } from '../rbac/permissions.js';

export type AccessRule = { kind: 'public' } | { kind: 'signed-in' } | PermissionRule;
export type PermissionRule = { kind: 'permission'; permission: Permission };

export const ACCESS_RULE = Symbol('ACCESS_RULE');

/** Every route must carry exactly one of these. The guard refuses a route that has none. */
export const Public = () => SetMetadata(ACCESS_RULE, { kind: 'public' } satisfies AccessRule);

export const SignedIn = () =>
  applyDecorators(
    SetMetadata(ACCESS_RULE, { kind: 'signed-in' } satisfies AccessRule),
    ApiBearerAuth(),
  );

export const RequirePermission = (permission: Permission) =>
  applyDecorators(
    SetMetadata(ACCESS_RULE, { kind: 'permission', permission } satisfies AccessRule),
    ApiBearerAuth(),
  );
