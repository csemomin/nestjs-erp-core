import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { lockLive } from '../common/find-live.js';
import { contains, type Page, paginate } from '../common/pagination.js';
import type { RequestContext } from '../tenancy/request-context.js';
import { TenantDb } from '../tenancy/tenant-db.js';
import type { CreateSupplierDto, UpdateSupplierDto, SupplierQueryDto } from './supplier.dto.js';
import { assertNoOpenOrders } from './open-orders.js';
import { Supplier } from './supplier.entity.js';

@Injectable()
export class SuppliersService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  list(ctx: RequestContext, query: SupplierQueryDto): Promise<Page<Supplier>> {
    return this.db.read(ctx, (tx) => {
      const suppliers = tx.createQueryBuilder(Supplier, 'supplier').orderBy('supplier.code', 'ASC');
      if (query.search) {
        suppliers.andWhere('(supplier.code ILIKE :term OR supplier.name ILIKE :term)', {
          term: contains(query.search),
        });
      }
      return paginate(suppliers, query);
    });
  }

  create(ctx: RequestContext, dto: CreateSupplierDto): Promise<Supplier> {
    return this.db.write(ctx, async (tx) => {
      const supplier = await tx.save(tx.create(Supplier, dto));
      await this.audit.record(tx, ctx, {
        action: 'supplier.create',
        entityId: supplier.id,
        after: supplier,
      });
      return supplier;
    });
  }

  update(ctx: RequestContext, id: string, dto: UpdateSupplierDto): Promise<Supplier> {
    return this.db.write(ctx, async (tx) => {
      const supplier = await lockLive(tx, Supplier, 'Supplier', id, 'update');
      const before = { ...supplier };
      const after = await tx.save(Supplier, tx.merge(Supplier, supplier, dto));
      await this.audit.record(tx, ctx, { action: 'supplier.update', entityId: id, before, after });
      return after;
    });
  }

  remove(ctx: RequestContext, id: string): Promise<void> {
    return this.db.write(ctx, async (tx) => {
      const supplier = await lockLive(tx, Supplier, 'Supplier', id, 'update');
      await assertNoOpenOrders(tx, 'supplier', id);
      await tx.softDelete(Supplier, id);
      await this.audit.record(tx, ctx, {
        action: 'supplier.delete',
        entityId: id,
        before: supplier,
      });
    });
  }
}
