import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('tenants')
export class Tenant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('text')
  slug: string;

  @Column('text')
  name: string;

  /** ISO 4217 code. Every amount of the tenant is in this currency. */
  @Column('char', { length: 3 })
  currency: string;
}
