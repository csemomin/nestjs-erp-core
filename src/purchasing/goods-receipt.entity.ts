import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('goods_receipts')
export class GoodsReceipt {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** @example GR-000007 */
  @Column('text')
  number: string;

  @Column('uuid')
  purchaseOrderId: string;

  /** The supplier's own delivery note number. */
  @Column('text', { nullable: true })
  deliveryNote: string | null;

  @Column('uuid')
  receivedBy: string;

  @CreateDateColumn({ type: 'timestamptz' })
  receivedAt: Date;
}

@Entity('goods_receipt_lines')
export class GoodsReceiptLine {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  goodsReceiptId: string;

  @Column('uuid')
  purchaseOrderLineId: string;

  @Column('bigint')
  quantity: number;

  @Column('bigint')
  valueMinor: number;
}
