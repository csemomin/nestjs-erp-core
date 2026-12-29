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
import { CreateSupplierDto, UpdateSupplierDto, SupplierQueryDto } from './supplier.dto.js';
import { Supplier } from './supplier.entity.js';
import { SuppliersService } from './suppliers.service.js';

@ApiTags('Suppliers')
@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly suppliers: SuppliersService) {}

  /** List suppliers. */
  @RequirePermission('supplier:read')
  @Get()
  @ApiOkResponse({ type: PageOf(Supplier) })
  list(@Ctx() ctx: RequestContext, @Query() query: SupplierQueryDto): Promise<Page<Supplier>> {
    return this.suppliers.list(ctx, query);
  }

  /** Create a supplier. */
  @RequirePermission('supplier:write')
  @Post()
  create(@Ctx() ctx: RequestContext, @Body() dto: CreateSupplierDto): Promise<Supplier> {
    return this.suppliers.create(ctx, dto);
  }

  /** Change a supplier. */
  @RequirePermission('supplier:write')
  @Patch(':id')
  update(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupplierDto,
  ): Promise<Supplier> {
    return this.suppliers.update(ctx, id, dto);
  }

  /** Soft delete a supplier. Refused while an order to it is open. */
  @RequirePermission('supplier:write')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.suppliers.remove(ctx, id);
  }
}
