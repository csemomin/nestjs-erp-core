import { ApiProperty } from '@nestjs/swagger';
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Names what happened, in the past tense. Receivers depend on these names. */
export const EVENT_TYPES = [
  'goods_receipt.posted',
  'purchase_order.approved',
  'stock.adjusted',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** Has no secret property on purpose: the API's database role is not allowed to read it. */
@Entity('webhook_endpoints')
export class WebhookEndpoint {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** @example https://hooks.larkfield.example/erp */
  @Column('text')
  url: string;

  @ApiProperty({ enum: EVENT_TYPES, enumName: 'WebhookEventType', isArray: true })
  @Column('text', { array: true })
  events: EventType[];

  /** False stops new deliveries and gives up on the ones that are still waiting. */
  @Column('boolean', { default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
