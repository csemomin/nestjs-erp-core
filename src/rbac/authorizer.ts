import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS } from '../redis/redis.module.js';
import { TenantDb } from '../tenancy/tenant-db.js';
import type { Permission } from './permissions.js';

const CACHE_TTL_SECONDS = 30;

/**
 * Answers "what may this user do now". Permissions are not in the access token, so taking a role
 * away works on the next request instead of when the token expires. Redis saves the query; if
 * Redis is down the database answers. The short TTL bounds how stale a cached answer can be.
 */
@Injectable()
export class Authorizer {
  private readonly logger = new Logger(Authorizer.name);

  constructor(
    private readonly db: TenantDb,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Null when the user does not exist or was deactivated. */
  async permissionsOf(tenantId: string, userId: string): Promise<Permission[] | null> {
    const key = cacheKey(tenantId, userId);
    const cached = await this.quietly(() => this.redis.get(key));
    if (cached) return JSON.parse(cached) as Permission[] | null;

    const permissions = await this.load(tenantId, userId);
    await this.quietly(() =>
      this.redis.set(key, JSON.stringify(permissions), 'EX', CACHE_TTL_SECONDS),
    );
    return permissions;
  }

  /** Call after the transaction that changed roles has committed. */
  async forget(tenantId: string, userIds: string[]): Promise<void> {
    if (userIds.length === 0) return;
    await this.quietly(() => this.redis.del(...userIds.map((id) => cacheKey(tenantId, id))));
  }

  private load(tenantId: string, userId: string): Promise<Permission[] | null> {
    return this.db.read({ tenantId }, async (tx) => {
      const [row] = await tx.query<{ permissions: Permission[] }[]>(
        `SELECT ARRAY(
           SELECT DISTINCT unnest(r.permissions)
             FROM user_roles ur JOIN roles r ON r.id = ur.role_id
            WHERE ur.user_id = u.id
         ) AS permissions
         FROM users u WHERE u.id = $1 AND u.is_active`,
        [userId],
      );
      return row?.permissions ?? null;
    });
  }

  private async quietly<T>(command: () => Promise<T>): Promise<T | null> {
    try {
      return await command();
    } catch (error) {
      this.logger.warn(`Permission cache unavailable: ${String(error)}`);
      return null;
    }
  }
}

const cacheKey = (tenantId: string, userId: string) => `authz:${tenantId}:${userId}`;
