import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { lockLive } from '../common/find-live.js';
import { contains, type Page, paginate } from '../common/pagination.js';
import { Problem } from '../common/problem.js';
import { assertNoOpenOrders } from '../purchasing/open-orders.js';
import type { RequestContext } from '../tenancy/request-context.js';
import { TenantDb } from '../tenancy/tenant-db.js';
import type { CreateWarehouseDto, UpdateWarehouseDto, WarehouseQueryDto } from './warehouse.dto.js';
import { Warehouse } from './warehouse.entity.js';

@Injectable()
export class WarehousesService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  list(ctx: RequestContext, query: WarehouseQueryDto): Promise<Page<Warehouse>> {
    return this.db.read(ctx, (tx) => {
      const warehouses = tx
        .createQueryBuilder(Warehouse, 'warehouse')
        .orderBy('warehouse.code', 'ASC');
      if (query.search) {
        warehouses.andWhere('(warehouse.code ILIKE :term OR warehouse.name ILIKE :term)', {
          term: contains(query.search),
        });
      }
      return paginate(warehouses, query);
    });
  }

  create(ctx: RequestContext, dto: CreateWarehouseDto): Promise<Warehouse> {
    return this.db.write(ctx, async (tx) => {
      const warehouse = await tx.save(tx.create(Warehouse, dto));
      await this.audit.record(tx, ctx, {
        action: 'warehouse.create',
        entityId: warehouse.id,
        after: warehouse,
      });
      return warehouse;
    });
  }

  update(ctx: RequestContext, id: string, dto: UpdateWarehouseDto): Promise<Warehouse> {
    return this.db.write(ctx, async (tx) => {
      const warehouse = await lockLive(tx, Warehouse, 'Warehouse', id, 'update');
      const before = { ...warehouse };
      const after = await tx.save(Warehouse, tx.merge(Warehouse, warehouse, dto));
      await this.audit.record(tx, ctx, { action: 'warehouse.update', entityId: id, before, after });
      return after;
    });
  }

  remove(ctx: RequestContext, id: string): Promise<void> {
    return this.db.write(ctx, async (tx) => {
      const warehouse = await lockLive(tx, Warehouse, 'Warehouse', id, 'update');
      const [{ stocked }] = await tx.query<[{ stocked: boolean }]>(
        `SELECT EXISTS (SELECT 1 FROM stock_levels WHERE warehouse_id = $1 AND quantity > 0) AS stocked`,
        [id],
      );
      if (stocked) throw Problem.conflict('HAS_STOCK', 'Transfer the remaining stock first');
      await assertNoOpenOrders(tx, 'warehouse', id);
      await tx.softDelete(Warehouse, id);
      await this.audit.record(tx, ctx, {
        action: 'warehouse.delete',
        entityId: id,
        before: warehouse,
      });
    });
  }
}
