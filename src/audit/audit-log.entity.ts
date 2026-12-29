import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('audit_logs')
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  actorId: string;

  @Column('text')
  requestId: string;

  /** @example purchase_order.approve */
  @Column('text')
  action: string;

  /** @example purchase_order */
  @Column('text')
  entityType: string;

  @Column('uuid')
  entityId: string;

  /** The record before the change; null when it was created. */
  @Column('jsonb', { nullable: true })
  before: Record<string, unknown> | null;

  /** The record after the change. */
  @Column('jsonb', { nullable: true })
  after: Record<string, unknown> | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
