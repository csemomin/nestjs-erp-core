import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenantDb } from './tenant-db.js';
import { Tenant } from './tenant.entity.js';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Tenant])],
  providers: [TenantDb],
  exports: [TenantDb],
})
export class TenancyModule {}
