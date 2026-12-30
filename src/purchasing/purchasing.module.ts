import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApprovalsModule } from '../approvals/approvals.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { WebhooksModule } from '../webhooks/webhooks.module.js';
import { GoodsReceipt, GoodsReceiptLine } from './goods-receipt.entity.js';
import { PurchaseOrder, PurchaseOrderLine } from './purchase-order.entity.js';
import { PurchaseOrderReader } from './purchase-order-reader.js';
import { PurchaseOrdersController } from './purchase-orders.controller.js';
import { PurchaseOrdersService } from './purchase-orders.service.js';
import { Requisition, RequisitionLine } from './requisition.entity.js';
import { RequisitionsController } from './requisitions.controller.js';
import { RequisitionsService } from './requisitions.service.js';
import { Supplier } from './supplier.entity.js';
import { SuppliersController } from './suppliers.controller.js';
import { SuppliersService } from './suppliers.service.js';

@Module({
  imports: [
    ApprovalsModule,
    InventoryModule,
    WebhooksModule,
    TypeOrmModule.forFeature([
      Supplier,
      Requisition,
      RequisitionLine,
      PurchaseOrder,
      PurchaseOrderLine,
      GoodsReceipt,
      GoodsReceiptLine,
    ]),
  ],
  controllers: [SuppliersController, RequisitionsController, PurchaseOrdersController],
  providers: [SuppliersService, RequisitionsService, PurchaseOrdersService, PurchaseOrderReader],
})
export class PurchasingModule {}
