import { Controller, Get, HttpStatus, Inject, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import type { Redis } from 'ioredis';
import { DataSource } from 'typeorm';
import { Public } from '../auth/access.js';
import { REDIS } from '../redis/redis.module.js';

@ApiExcludeController()
@Controller('health')
export class HealthController {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** The process is up. Restart the container when this fails. */
  @Public()
  @Get('live')
  live() {
    return { status: 'ok' };
  }

  /** Dependencies answer. Take the instance out of the load balancer when this fails. */
  @Public()
  @Get('ready')
  async ready(@Res({ passthrough: true }) response: Response) {
    const [database, redis] = await Promise.all([
      isUp(this.dataSource.query('SELECT 1')),
      isUp(this.redis.ping()),
    ]);
    const ready = database && redis;
    response.status(ready ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return { status: ready ? 'ok' : 'unavailable', database, redis };
  }
}

async function isUp(check: Promise<unknown>): Promise<boolean> {
  try {
    await check;
    return true;
  } catch {
    return false;
  }
}
