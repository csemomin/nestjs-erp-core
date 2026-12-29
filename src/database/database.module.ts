import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { SnakeCaseNaming } from './naming.js';
import { registerPgTypes } from './pg-types.js';

@Global()
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ENV],
      useFactory: (env: Env) => {
        registerPgTypes();
        return {
          type: 'postgres',
          url: env.databaseUrl,
          applicationName: 'erp-api',
          poolSize: env.databasePoolSize,
          namingStrategy: new SnakeCaseNaming(),
          autoLoadEntities: true,
          synchronize: false,
        };
      },
    }),
  ],
})
export class DatabaseModule {}
