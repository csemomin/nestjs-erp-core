import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { RequisitionStatus } from './status.js';

@Entity('requisitions')
export class Requisition {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** @example PR-000012 */
  @Column('text')
  number: string;

  @Column('text')
  status: RequisitionStatus;

  /** @example Restock before the spring sale */
  @Column('text')
  purpose: string;

  @Column('bigint')
  estimatedTotalMinor: number;

  @Column('uuid')
  requestedBy: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('requisition_lines')
export class RequisitionLine {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  requisitionId: string;

  @Column('int')
  lineNo: number;

  @Column('uuid')
  productId: string;

  @Column('bigint')
  quantity: number;

  @Column('bigint')
  estimatedUnitPriceMinor: number;

  /** How much of it is on purchase orders that are not rejected or cancelled. */
  @Column('bigint', { default: 0 })
  orderedQuantity: number;
}
