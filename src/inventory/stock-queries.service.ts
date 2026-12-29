import { Injectable } from '@nestjs/common';
import { contains, type Page, paginate, paginateRaw } from '../common/pagination.js';
import { Product } from '../products/product.entity.js';
import type { RequestContext } from '../tenancy/request-context.js';
import { TenantDb } from '../tenancy/tenant-db.js';
import { Warehouse } from '../warehouses/warehouse.entity.js';
import type { MovementQueryDto, StockLevelDto, StockQueryDto } from './inventory.dto.js';
import { StockMovement } from './stock-movement.entity.js';
import { averageCostMinor } from './valuation.js';

@Injectable()
export class StockQueriesService {
  constructor(private readonly db: TenantDb) {}

  levels(ctx: RequestContext, query: StockQueryDto): Promise<Page<StockLevelDto>> {
    return this.db.read(ctx, async (tx) => {
      const levels = tx
        .createQueryBuilder()
        .select('product.id', 'productId')
        .addSelect('product.sku', 'sku')
        .addSelect('product.name', 'productName')
        .addSelect('product.unit', 'unit')
        .addSelect('product.reorder_level', 'reorderLevel')
        .addSelect('warehouse.id', 'warehouseId')
        .addSelect('warehouse.code', 'warehouseCode')
        .addSelect('level.quantity', 'quantity')
        .addSelect('level.value_minor', 'valueMinor')
        .from('stock_levels', 'level')
        .innerJoin(Product, 'product', 'product.id = level.product_id')
        .innerJoin(Warehouse, 'warehouse', 'warehouse.id = level.warehouse_id')
        .orderBy('product.sku', 'ASC')
        .addOrderBy('warehouse.code', 'ASC');

      const { productId, warehouseId, search, lowStock } = query;
      if (productId) levels.andWhere('product.id = :productId', { productId });
      if (warehouseId) levels.andWhere('warehouse.id = :warehouseId', { warehouseId });
      if (lowStock) levels.andWhere('level.quantity <= product.reorder_level');
      if (search) {
        levels.andWhere('(product.sku ILIKE :term OR product.name ILIKE :term)', {
          term: contains(search),
        });
      }
      const page = await paginateRaw<Omit<StockLevelDto, 'averageCostMinor'>>(tx, levels, query);
      return {
        ...page,
        data: page.data.map((row) => ({ ...row, averageCostMinor: averageCostMinor(row) })),
      };
    });
  }

  movements(ctx: RequestContext, query: MovementQueryDto): Promise<Page<StockMovement>> {
    return this.db.read(ctx, (tx) => {
      const movements = tx
        .createQueryBuilder(StockMovement, 'movement')
        .orderBy('movement.seq', 'DESC');
      const { productId, warehouseId, operationId } = query;
      if (productId) movements.andWhere('movement.productId = :productId', { productId });
      if (warehouseId) movements.andWhere('movement.warehouseId = :warehouseId', { warehouseId });
      if (operationId) movements.andWhere('movement.operationId = :operationId', { operationId });
      return paginate(movements, query);
    });
  }
}
