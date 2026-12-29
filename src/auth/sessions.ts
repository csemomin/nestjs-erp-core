import { createHash, randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { Problem } from '../common/problem.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { REDIS } from '../redis/redis.module.js';

export interface Session {
  tenantId: string;
  userId: string;
}

const LOGIN_ATTEMPTS = 10;
const LOGIN_WINDOW_SECONDS = 60;

/** Refresh tokens and sign-in throttling. Both expire by themselves, which is why they are in Redis. */
@Injectable()
export class Sessions {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async open(session: Session): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const ttl = this.env.refreshTokenTtlSeconds;
    await this.required(() =>
      this.redis.set(refreshKey(token), JSON.stringify(session), 'EX', ttl),
    );
    return token;
  }

  /** GETDEL makes a refresh token single-use even when two requests race with the same one. */
  async redeem(token: string): Promise<Session | null> {
    const stored = await this.required(() => this.redis.getdel(refreshKey(token)));
    return stored ? (JSON.parse(stored) as Session) : null;
  }

  async throttleLogin(tenantSlug: string, email: string): Promise<void> {
    const key = `login:${sha256(`${tenantSlug}:${email}`)}`;
    const attempts = await this.required(async () => {
      const count = await this.redis.incr(key);
      if (count === 1) await this.redis.expire(key, LOGIN_WINDOW_SECONDS);
      return count;
    });
    if (attempts > LOGIN_ATTEMPTS) {
      throw new Problem(
        HttpStatus.TOO_MANY_REQUESTS,
        'TOO_MANY_ATTEMPTS',
        `Too many sign-in attempts. Try again in ${LOGIN_WINDOW_SECONDS} seconds.`,
      );
    }
  }

  private async required<T>(command: () => Promise<T>): Promise<T> {
    try {
      return await command();
    } catch {
      throw new Problem(
        HttpStatus.SERVICE_UNAVAILABLE,
        'SESSION_STORE_UNAVAILABLE',
        'Sign-in is unavailable right now',
      );
    }
  }
}

/** Only a hash is stored, so reading Redis does not hand out usable tokens. */
const refreshKey = (token: string) => `refresh:${sha256(token)}`;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
