import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { lockLive } from '../common/find-live.js';
import { contains, type Page, paginate } from '../common/pagination.js';
import { Problem } from '../common/problem.js';
import { assertNoOpenOrders } from '../purchasing/open-orders.js';
import type { RequestContext } from '../tenancy/request-context.js';
import { TenantDb } from '../tenancy/tenant-db.js';
import type { CreateProductDto, ProductQueryDto, UpdateProductDto } from './product.dto.js';
import { Product } from './product.entity.js';

@Injectable()
export class ProductsService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  list(ctx: RequestContext, query: ProductQueryDto): Promise<Page<Product>> {
    return this.db.read(ctx, (tx) => {
      const products = tx
        .createQueryBuilder(Product, 'product')
        .orderBy(`product.${query.sort ?? 'sku'}`, query.order === 'desc' ? 'DESC' : 'ASC')
        // Names and dates can tie; the id keeps rows from moving between pages.
        .addOrderBy('product.id', 'ASC');
      if (query.includeDeleted) products.withDeleted();
      if (query.search) {
        products.andWhere('(product.sku ILIKE :term OR product.name ILIKE :term)', {
          term: contains(query.search),
        });
      }
      return paginate(products, query);
    });
  }

  get(ctx: RequestContext, id: string): Promise<Product> {
    return this.db.read(ctx, async (tx) => {
      const product = await tx.findOne(Product, { where: { id }, withDeleted: true });
      if (!product) throw Problem.notFound('Product', id);
      return product;
    });
  }

  create(ctx: RequestContext, dto: CreateProductDto): Promise<Product> {
    return this.db.write(ctx, async (tx) => {
      const product = await tx.save(tx.create(Product, dto));
      await this.audit.record(tx, ctx, {
        action: 'product.create',
        entityId: product.id,
        after: product,
      });
      return product;
    });
  }

  update(ctx: RequestContext, id: string, dto: UpdateProductDto): Promise<Product> {
    return this.db.write(ctx, async (tx) => {
      const product = await lockLive(tx, Product, 'Product', id, 'update');
      const before = { ...product };
      const after = await tx.save(Product, tx.merge(Product, product, dto));
      await this.audit.record(tx, ctx, { action: 'product.update', entityId: id, before, after });
      return after;
    });
  }

  /**
   * Soft delete. The row lock conflicts with the share lock that every stock movement and every
   * new order takes on its product, so neither can slip in between the checks and the delete.
   */
  remove(ctx: RequestContext, id: string): Promise<void> {
    return this.db.write(ctx, async (tx) => {
      const product = await lockLive(tx, Product, 'Product', id, 'update');
      const [{ stocked }] = await tx.query<[{ stocked: boolean }]>(
        `SELECT EXISTS (SELECT 1 FROM stock_levels WHERE product_id = $1 AND quantity > 0) AS stocked`,
        [id],
      );
      if (stocked) {
        throw Problem.conflict('HAS_STOCK', 'Issue or move the remaining stock first');
      }
      await assertNoOpenOrders(tx, 'product', id);
      await tx.softDelete(Product, id);
      await this.audit.record(tx, ctx, {
        action: 'product.delete',
        entityId: id,
        before: product,
      });
    });
  }

  /** Fails with DUPLICATE when a live product has taken the SKU in the meantime. */
  restore(ctx: RequestContext, id: string): Promise<Product> {
    return this.db.write(ctx, async (tx) => {
      await tx.restore(Product, id);
      const product = await tx.findOneBy(Product, { id });
      if (!product) throw Problem.notFound('Product', id);
      await this.audit.record(tx, ctx, {
        action: 'product.restore',
        entityId: id,
        after: product,
      });
      return product;
    });
  }
}
