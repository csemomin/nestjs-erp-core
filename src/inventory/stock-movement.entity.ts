import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

export const MOVEMENT_REASONS = [
  'SALE',
  'INTERNAL_USE',
  'TRANSFER',
  'OPENING_BALANCE',
  'COUNT_CORRECTION',
  'DAMAGE',
  'PURCHASE',
] as const;
export type MovementReason = (typeof MOVEMENT_REASONS)[number];

export const OPERATION_TYPES = [
  'stock_issue',
  'stock_transfer',
  'stock_adjustment',
  'goods_receipt',
] as const;
export type OperationType = (typeof OPERATION_TYPES)[number];

/** One append-only line of stock history. */
@Entity('stock_movements')
export class StockMovement {
  /** Position in the history. Grows with every movement; gaps are normal. */
  @PrimaryColumn('bigint')
  seq: number;

  @Column('uuid')
  id: string;

  @Column('text')
  operationType: OperationType;

  /** Shared by all movements of one request or document. */
  @Column('uuid')
  operationId: string;

  @Column('uuid')
  productId: string;

  @Column('uuid')
  warehouseId: string;

  /** Positive in, negative out. */
  @Column('bigint')
  quantity: number;

  /** Change in stock value, in minor units, with the same sign as the quantity. */
  @Column('bigint')
  valueMinor: number;

  /** Quantity on hand right after this movement. */
  @Column('bigint')
  balanceQuantity: number;

  @Column('bigint')
  balanceValueMinor: number;

  @Column('text')
  reason: MovementReason;

  @Column('text', { nullable: true })
  note: string | null;

  @Column('uuid')
  createdBy: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
