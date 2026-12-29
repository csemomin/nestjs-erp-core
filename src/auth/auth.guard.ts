import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { Problem } from '../common/problem.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { Authorizer } from '../rbac/authorizer.js';
import { ACCESS_RULE, type AccessRule } from './access.js';

export interface AccessTokenClaims {
  sub: string;
  tid: string;
}

const SAFE_METHODS = new Set(['GET', 'HEAD']);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly authorizer: Authorizer,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(host: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.get<AccessRule | undefined>(ACCESS_RULE, host.getHandler());
    // Fail closed: forgetting the decorator must not publish an endpoint.
    if (!rule) throw Problem.forbidden('NO_ACCESS_RULE', 'This endpoint has no access rule');
    if (rule.kind === 'public') return true;

    const request = host.switchToHttp().getRequest<Request>();
    const { sub: userId, tid: tenantId } = await this.claimsOf(request);
    const permissions = await this.authorizer.permissionsOf(tenantId, userId);
    if (!permissions) throw Problem.unauthorized('ACCOUNT_DISABLED', 'This account is not active');
    if (rule.kind === 'permission' && !permissions.includes(rule.permission)) {
      throw Problem.forbidden(
        'MISSING_PERMISSION',
        `This needs the ${rule.permission} permission`,
        {
          permission: rule.permission,
        },
      );
    }
    // Signing in, refreshing and signing out are not permission rules, so they keep working.
    if (this.env.readOnly && rule.kind === 'permission' && !SAFE_METHODS.has(request.method)) {
      throw Problem.forbidden('READ_ONLY', 'This is a read-only demo, so nothing can be changed');
    }
    request.context = { tenantId, userId, requestId: request.requestId };
    return true;
  }

  private async claimsOf(request: Request): Promise<AccessTokenClaims> {
    const [scheme, token] = request.get('authorization')?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) {
      throw Problem.unauthorized('UNAUTHENTICATED', 'Send an access token as a Bearer token');
    }
    try {
      return await this.jwt.verifyAsync<AccessTokenClaims>(token);
    } catch {
      throw Problem.unauthorized('INVALID_TOKEN', 'The access token is not valid or has expired');
    }
  }
}
