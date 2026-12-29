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
import { CreateProductDto, ProductQueryDto, UpdateProductDto } from './product.dto.js';
import { Product } from './product.entity.js';
import { ProductsService } from './products.service.js';

@ApiTags('Products')
@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  /** List products. */
  @RequirePermission('product:read')
  @Get()
  @ApiOkResponse({ type: PageOf(Product) })
  list(@Ctx() ctx: RequestContext, @Query() query: ProductQueryDto): Promise<Page<Product>> {
    return this.products.list(ctx, query);
  }

  /** Get one product, deleted ones included. */
  @RequirePermission('product:read')
  @Get(':id')
  get(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string): Promise<Product> {
    return this.products.get(ctx, id);
  }

  /** Create a product. */
  @RequirePermission('product:write')
  @Post()
  create(@Ctx() ctx: RequestContext, @Body() dto: CreateProductDto): Promise<Product> {
    return this.products.create(ctx, dto);
  }

  /** Change a product. */
  @RequirePermission('product:write')
  @Patch(':id')
  update(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ): Promise<Product> {
    return this.products.update(ctx, id, dto);
  }

  /** Soft delete a product. Refused while it is in stock or on an open order. */
  @RequirePermission('product:write')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.products.remove(ctx, id);
  }

  /** Bring back a deleted product. */
  @RequirePermission('product:write')
  @Post(':id/restore')
  @HttpCode(HttpStatus.OK)
  restore(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string): Promise<Product> {
    return this.products.restore(ctx, id);
  }
}
