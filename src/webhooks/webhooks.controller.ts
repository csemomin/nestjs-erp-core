import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../auth/access.js';
import { type Page, PageOf } from '../common/pagination.js';
import { Ctx, type RequestContext } from '../tenancy/request-context.js';
import {
  CreateWebhookEndpointDto,
  UpdateWebhookEndpointDto,
  WebhookDeliveryQueryDto,
  WebhookEndpointQueryDto,
  WebhookEndpointWithSecretDto,
} from './webhook.dto.js';
import { WebhookDeliveriesService } from './webhook-deliveries.service.js';
import { WebhookDelivery } from './webhook-delivery.entity.js';
import { WebhookEndpoint } from './webhook-endpoint.entity.js';
import { WebhookEndpointsService } from './webhook-endpoints.service.js';

@ApiTags('Webhooks')
@Controller('webhook-endpoints')
export class WebhookEndpointsController {
  constructor(private readonly endpoints: WebhookEndpointsService) {}

  /** List webhook endpoints. Secrets are never part of the answer. */
  @RequirePermission('webhook:read')
  @Get()
  @ApiOkResponse({ type: PageOf(WebhookEndpoint) })
  list(
    @Ctx() ctx: RequestContext,
    @Query() query: WebhookEndpointQueryDto,
  ): Promise<Page<WebhookEndpoint>> {
    return this.endpoints.list(ctx, query);
  }

  /** Register an endpoint. The answer holds its secret, this one time. */
  @RequirePermission('webhook:manage')
  @Post()
  create(
    @Ctx() ctx: RequestContext,
    @Body() dto: CreateWebhookEndpointDto,
  ): Promise<WebhookEndpointWithSecretDto> {
    return this.endpoints.create(ctx, dto);
  }

  /** Switch an endpoint on or off. */
  @RequirePermission('webhook:manage')
  @Patch(':id')
  update(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWebhookEndpointDto,
  ): Promise<WebhookEndpoint> {
    return this.endpoints.update(ctx, id, dto);
  }

  /** Replace the secret. The old one stops working at once. */
  @RequirePermission('webhook:manage')
  @Post(':id/rotate-secret')
  @HttpCode(HttpStatus.OK)
  rotateSecret(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<WebhookEndpointWithSecretDto> {
    return this.endpoints.rotateSecret(ctx, id);
  }
}

@ApiTags('Webhooks')
@Controller('webhook-deliveries')
export class WebhookDeliveriesController {
  constructor(private readonly deliveries: WebhookDeliveriesService) {}

  /** What was sent where, newest first. Filter by status DEAD to see what needs attention. */
  @RequirePermission('webhook:read')
  @Get()
  @ApiOkResponse({ type: PageOf(WebhookDelivery) })
  list(
    @Ctx() ctx: RequestContext,
    @Query() query: WebhookDeliveryQueryDto,
  ): Promise<Page<WebhookDelivery>> {
    return this.deliveries.list(ctx, query);
  }

  /** Send a dead delivery again, with the same event id and a new round of attempts. */
  @RequirePermission('webhook:manage')
  @Post(':id/resend')
  @HttpCode(HttpStatus.OK)
  resend(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<WebhookDelivery> {
    return this.deliveries.resend(ctx, id);
  }
}
