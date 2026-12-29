import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { ApprovalStepDto } from '../approvals/approval.dto.js';
import { MAX_LINES, MAX_QUANTITY, MAX_UNIT_PRICE_MINOR } from '../common/limits.js';
import { PageQuery } from '../common/pagination.js';
import { GoodsReceipt } from './goods-receipt.entity.js';
import { PurchaseOrder } from './purchase-order.entity.js';
import { PURCHASE_ORDER_STATUSES, type PurchaseOrderStatus } from './status.js';

export class CreatePurchaseOrderLineDto {
  /** Line of the approved requisition. The product comes from there. */
  @IsUUID()
  requisitionLineId: string;

  /** At most what is still open on the requisition line. */
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity: number;

  /** Agreed price of one unit in minor units. */
  @IsInt()
  @Min(0)
  @Max(MAX_UNIT_PRICE_MINOR)
  unitPriceMinor: number;
}

export class CreatePurchaseOrderDto {
  @IsUUID()
  requisitionId: string;

  @IsUUID()
  supplierId: string;

  /** Where the goods are to be delivered. */
  @IsUUID()
  warehouseId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ArrayUnique((line: CreatePurchaseOrderLineDto) => line.requisitionLineId)
  @ValidateNested({ each: true })
  @Type(() => CreatePurchaseOrderLineDto)
  lines: CreatePurchaseOrderLineDto[];
}

export class PurchaseOrderQueryDto extends PageQuery {
  @IsOptional()
  @IsIn(PURCHASE_ORDER_STATUSES)
  status?: PurchaseOrderStatus;

  @IsOptional()
  @IsUUID()
  supplierId?: string;

  /** Only documents whose next approval is mine to give. */
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  awaitingMe?: boolean;
}

export class ReceiveLineDto {
  @IsUUID()
  purchaseOrderLineId: string;

  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity: number;
}

export class ReceiveGoodsDto {
  /** @example DN-7781 */
  @IsOptional()
  @IsString()
  @Length(1, 100)
  deliveryNote?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ArrayUnique((line: ReceiveLineDto) => line.purchaseOrderLineId)
  @ValidateNested({ each: true })
  @Type(() => ReceiveLineDto)
  lines: ReceiveLineDto[];
}

export class PurchaseOrderSummaryDto extends PurchaseOrder {
  supplierName: string;
  warehouseCode: string;
  createdByName: string;
}

export class PurchaseOrderLineDto {
  id: string;
  lineNo: number;
  requisitionLineId: string;
  productId: string;
  sku: string;
  productName: string;
  quantity: number;
  unitPriceMinor: number;
  receivedQuantity: number;
}

export class PurchaseOrderDetailDto extends PurchaseOrderSummaryDto {
  lines: PurchaseOrderLineDto[];
  approvals: ApprovalStepDto[];
  receipts: GoodsReceipt[];
}

export class GoodsReceiptResultDto {
  receipt: GoodsReceipt;
  purchaseOrder: PurchaseOrderDetailDto;
}
