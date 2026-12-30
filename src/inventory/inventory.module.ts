import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LedgerModule } from '../ledger/ledger.module.js';
import { WebhooksModule } from '../webhooks/webhooks.module.js';
import { InventoryController } from './inventory.controller.js';
import { InventoryService } from './inventory.service.js';
import { StockMovement } from './stock-movement.entity.js';
import { StockQueriesService } from './stock-queries.service.js';

@Module({
  imports: [LedgerModule, WebhooksModule, TypeOrmModule.forFeature([StockMovement])],
  controllers: [InventoryController],
  providers: [InventoryService, StockQueriesService],
  exports: [InventoryService],
})
export class InventoryModule {}
