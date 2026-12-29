import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export const ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

/** Accounts the code posts to. A tenant can rename and renumber them; the key stays. */
export const SYSTEM_ACCOUNTS = [
  'INVENTORY',
  'GOODS_RECEIVED_NOT_INVOICED',
  'OPENING_BALANCE',
  'COST_OF_GOODS_SOLD',
  'INTERNAL_USE',
  'STOCK_DIFFERENCE',
  'STOCK_WRITE_OFF',
] as const;
export type SystemAccount = (typeof SYSTEM_ACCOUNTS)[number];

@Entity('accounts')
export class Account {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** @example 1200 */
  @Column('text')
  code: string;

  /** @example Inventory */
  @Column('text')
  name: string;

  @Column('text')
  type: AccountType;

  /** Set on accounts that the system posts to by itself. */
  @Column('text', { nullable: true })
  systemKey: SystemAccount | null;
}
