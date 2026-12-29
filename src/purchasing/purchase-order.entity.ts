import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { PurchaseOrderStatus } from './status.js';

@Entity('purchase_orders')
export class PurchaseOrder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** @example PO-000031 */
  @Column('text')
  number: string;

  @Column('text')
  status: PurchaseOrderStatus;

  @Column('uuid')
  requisitionId: string;

  @Column('uuid')
  supplierId: string;

  /** Where the goods are delivered. */
  @Column('uuid')
  warehouseId: string;

  @Column('bigint')
  totalMinor: number;

  @Column('uuid')
  createdBy: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('purchase_order_lines')
export class PurchaseOrderLine {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  purchaseOrderId: string;

  @Column('int')
  lineNo: number;

  @Column('uuid')
  requisitionLineId: string;

  @Column('uuid')
  productId: string;

  @Column('bigint')
  quantity: number;

  @Column('bigint')
  unitPriceMinor: number;

  @Column('bigint', { default: 0 })
  receivedQuantity: number;
}
