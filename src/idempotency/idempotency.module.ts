import { Global, Module } from '@nestjs/common';
import { IdempotentRunner } from './idempotent-runner.js';

@Global()
@Module({ providers: [IdempotentRunner], exports: [IdempotentRunner] })
export class IdempotencyModule {}
