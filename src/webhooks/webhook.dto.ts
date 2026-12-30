import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
} from 'class-validator';
import { PageQuery } from '../common/pagination.js';
import { DELIVERY_STATUSES, type DeliveryStatus } from './webhook-delivery.entity.js';
import { EVENT_TYPES, type EventType, WebhookEndpoint } from './webhook-endpoint.entity.js';

export class CreateWebhookEndpointDto {
  /**
   * Must start with https:// and be reachable from the public internet.
   * @example https://hooks.larkfield.example/erp
   */
  @IsString()
  @Length(1, 2_000)
  url: string;

  /** The events this endpoint receives. */
  @ApiProperty({ enum: EVENT_TYPES, enumName: 'WebhookEventType', isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsIn(EVENT_TYPES, { each: true })
  events: EventType[];
}

export class UpdateWebhookEndpointDto {
  /** False stops new deliveries and gives up on the ones that are still waiting. */
  @IsBoolean()
  isActive: boolean;
}

export class WebhookEndpointWithSecretDto extends WebhookEndpoint {
  /**
   * The receiver checks signatures with this. It is shown only now and cannot be read again.
   * @example whsec_c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LTEyMw==
   */
  secret: string;
}

export class WebhookEndpointQueryDto extends PageQuery {}

export class WebhookDeliveryQueryDto extends PageQuery {
  @ApiProperty({ enum: DELIVERY_STATUSES, enumName: 'WebhookDeliveryStatus', required: false })
  @IsOptional()
  @IsIn(DELIVERY_STATUSES)
  status?: DeliveryStatus;

  @IsOptional()
  @IsUUID()
  endpointId?: string;

  @IsOptional()
  @IsUUID()
  eventId?: string;
}
