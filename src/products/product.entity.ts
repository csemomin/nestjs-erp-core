import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('products')
export class Product {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** @example LMP-0420 */
  @Column('text')
  sku: string;

  /** @example Folding work lamp */
  @Column('text')
  name: string;

  /**
   * Smallest unit that is counted. Quantities are whole numbers of it.
   * @example piece
   */
  @Column('text')
  unit: string;

  /** Stock at or below this shows up in the low-stock filter. */
  @Column('bigint', { default: 0 })
  reorderLevel: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  /** Set when the product was deleted. History keeps pointing at it. */
  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
