import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export const DOCUMENT_TYPES = ['requisition', 'purchase_order'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

@Entity('approval_rules')
export class ApprovalRule {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('text')
  documentType: DocumentType;

  @Column('int')
  stepNo: number;

  /** The step is needed for documents of this amount or more. */
  @Column('bigint')
  minAmountMinor: number;

  @Column('uuid')
  roleId: string;
}

export type ApprovalStepStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

@Entity('approval_steps')
export class ApprovalStep {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('text')
  documentType: DocumentType;

  @Column('uuid')
  documentId: string;

  @Column('int')
  stepNo: number;

  @Column('uuid')
  roleId: string;

  @Column('text', { default: 'PENDING' })
  status: ApprovalStepStatus;

  @Column('uuid', { nullable: true })
  decidedBy: string | null;

  @Column('timestamptz', { nullable: true })
  decidedAt: Date | null;

  @Column('text', { nullable: true })
  comment: string | null;
}
