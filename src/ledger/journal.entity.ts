import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('journal_entries')
export class JournalEntry {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Position in the journal. Grows with every entry; gaps are normal. */
  @Column('bigint')
  seq: number;

  /** @example 2026-12-29 */
  @Column('date')
  entryDate: string;

  @Column('text')
  memo: string;

  /**
   * What caused the entry.
   * @example stock_issue
   */
  @Column('text')
  sourceType: string;

  @Column('uuid')
  sourceId: string;

  @Column('uuid')
  createdBy: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

@Entity('journal_lines')
export class JournalLine {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  entryId: string;

  @Column('int')
  lineNo: number;

  @Column('uuid')
  accountId: string;

  @Column('uuid', { nullable: true })
  warehouseId: string | null;

  @Column('bigint')
  debitMinor: number;

  @Column('bigint')
  creditMinor: number;
}
