import {
  Body,
  Controller,
  Delete,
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
import { CreateWarehouseDto, UpdateWarehouseDto, WarehouseQueryDto } from './warehouse.dto.js';
import { Warehouse } from './warehouse.entity.js';
import { WarehousesService } from './warehouses.service.js';

@ApiTags('Warehouses')
@Controller('warehouses')
export class WarehousesController {
  constructor(private readonly warehouses: WarehousesService) {}

  /** List warehouses. */
  @RequirePermission('warehouse:read')
  @Get()
  @ApiOkResponse({ type: PageOf(Warehouse) })
  list(@Ctx() ctx: RequestContext, @Query() query: WarehouseQueryDto): Promise<Page<Warehouse>> {
    return this.warehouses.list(ctx, query);
  }

  /** Create a warehouse. */
  @RequirePermission('warehouse:write')
  @Post()
  create(@Ctx() ctx: RequestContext, @Body() dto: CreateWarehouseDto): Promise<Warehouse> {
    return this.warehouses.create(ctx, dto);
  }

  /** Change a warehouse. */
  @RequirePermission('warehouse:write')
  @Patch(':id')
  update(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWarehouseDto,
  ): Promise<Warehouse> {
    return this.warehouses.update(ctx, id, dto);
  }

  /** Soft delete a warehouse. Refused while it holds stock or expects a delivery. */
  @RequirePermission('warehouse:write')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.warehouses.remove(ctx, id);
  }
}
