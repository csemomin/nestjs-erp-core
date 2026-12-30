import { Module } from '@nestjs/common';
import { ApprovalsModule } from './approvals/approvals.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { IdempotencyModule } from './idempotency/idempotency.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { LedgerModule } from './ledger/ledger.module.js';
import { ProductsModule } from './products/products.module.js';
import { PurchasingModule } from './purchasing/purchasing.module.js';
import { RbacModule } from './rbac/rbac.module.js';
import { RedisModule } from './redis/redis.module.js';
import { TenancyModule } from './tenancy/tenancy.module.js';
import { WarehousesModule } from './warehouses/warehouses.module.js';
import { WebhooksModule } from './webhooks/webhooks.module.js';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    RedisModule,
    TenancyModule,
    RbacModule,
    AuthModule,
    AuditModule,
    IdempotencyModule,
    ProductsModule,
    WarehousesModule,
    WebhooksModule,
    LedgerModule,
    InventoryModule,
    ApprovalsModule,
    PurchasingModule,
    HealthModule,
  ],
})
export class AppModule {}
