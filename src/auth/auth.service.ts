import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { Problem } from '../common/problem.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { Authorizer } from '../rbac/authorizer.js';
import { User } from '../rbac/user.entity.js';
import type { RequestContext } from '../tenancy/request-context.js';
import { TenantDb } from '../tenancy/tenant-db.js';
import { Tenant } from '../tenancy/tenant.entity.js';
import type { LoginDto, MeDto, TokenPairDto } from './auth.dto.js';
import type { AccessTokenClaims } from './auth.guard.js';
import { hashPassword, verifyPassword } from './password.js';
import { type Session, Sessions } from './sessions.js';

@Injectable()
export class AuthService {
  /** Compared against when the user is unknown, so both cases take the same time. */
  private readonly decoyHash = hashPassword('decoy');

  constructor(
    private readonly dataSource: DataSource,
    private readonly db: TenantDb,
    private readonly jwt: JwtService,
    private readonly sessions: Sessions,
    private readonly authorizer: Authorizer,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async login({ tenant: slug, email, password }: LoginDto): Promise<TokenPairDto> {
    await this.sessions.throttleLogin(slug, email);

    const tenant = await this.dataSource.manager.findOneBy(Tenant, { slug });
    const user = tenant && (await this.findUser(tenant.id, email));
    const matches = await verifyPassword(password, user?.passwordHash ?? (await this.decoyHash));
    if (!tenant || !user?.isActive || !matches) {
      throw Problem.unauthorized('BAD_CREDENTIALS', 'The company, email or password is wrong');
    }
    return this.issueTokens({ tenantId: tenant.id, userId: user.id });
  }

  async refresh(refreshToken: string): Promise<TokenPairDto> {
    const session = await this.sessions.redeem(refreshToken);
    const active =
      session && (await this.authorizer.permissionsOf(session.tenantId, session.userId)) !== null;
    if (!session || !active) {
      throw Problem.unauthorized('INVALID_REFRESH_TOKEN', 'Sign in again');
    }
    return this.issueTokens(session);
  }

  async logout(refreshToken: string): Promise<void> {
    await this.sessions.redeem(refreshToken);
  }

  async me(ctx: RequestContext): Promise<MeDto> {
    const permissions = await this.authorizer.permissionsOf(ctx.tenantId, ctx.userId);
    return this.db.read(ctx, async (tx) => {
      const user = await tx.findOneByOrFail(User, { id: ctx.userId });
      const tenant = await tx.findOneByOrFail(Tenant, { id: ctx.tenantId });
      const roles = await tx.query<{ name: string }[]>(
        `SELECT r.name FROM roles r JOIN user_roles ur ON ur.role_id = r.id
          WHERE ur.user_id = $1 ORDER BY r.name`,
        [ctx.userId],
      );
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        tenant: tenant.slug,
        currency: tenant.currency,
        roles: roles.map((role) => role.name),
        permissions: permissions ?? [],
        readOnly: this.env.readOnly,
      };
    });
  }

  private findUser(tenantId: string, email: string): Promise<User | null> {
    return this.db.read({ tenantId }, (tx) =>
      tx.findOne(User, {
        where: { email },
        select: { id: true, isActive: true, passwordHash: true },
      }),
    );
  }

  private async issueTokens(session: Session): Promise<TokenPairDto> {
    const claims: AccessTokenClaims = { sub: session.userId, tid: session.tenantId };
    return {
      accessToken: await this.jwt.signAsync(claims),
      refreshToken: await this.sessions.open(session),
      tokenType: 'Bearer',
      expiresIn: this.env.accessTokenTtlSeconds,
    };
  }
}
