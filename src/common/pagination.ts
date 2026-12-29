import type { Type } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { Type as TransformType } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import type { EntityManager, ObjectLiteral, SelectQueryBuilder } from 'typeorm';

export class PageQuery {
  /** Page number, starting at 1. */
  @TransformType(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  page: number = 1;

  /** Rows per page. */
  @TransformType(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 25;
}

export class PageMeta {
  page: number;
  pageSize: number;
  total: number;
}

export interface Page<T> {
  data: T[];
  meta: PageMeta;
}

/** Builds a concrete response class per item type, because OpenAPI has no generics. */
export function PageOf<T>(item: Type<T>): Type<Page<T>> {
  class PageDto implements Page<T> {
    @ApiProperty({ type: [item] })
    data: T[];

    @ApiProperty({ type: PageMeta })
    meta: PageMeta;
  }
  Object.defineProperty(PageDto, 'name', { value: `${item.name.replace(/Dto$/, '')}Page` });
  return PageDto;
}

export async function paginate<T extends ObjectLiteral>(
  query: SelectQueryBuilder<T>,
  { page, pageSize }: PageQuery,
): Promise<Page<T>> {
  const [data, total] = await query
    .skip((page - 1) * pageSize)
    .take(pageSize)
    .getManyAndCount();
  return { data, meta: { page, pageSize, total } };
}

/** Escapes LIKE wildcards so a search for "50%" does not match everything. */
export function contains(term: string): string {
  return `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

/** For lists that join several tables and return plain rows instead of entities. */
export async function paginateRaw<T extends ObjectLiteral>(
  tx: EntityManager,
  query: SelectQueryBuilder<ObjectLiteral>,
  { page, pageSize }: PageQuery,
): Promise<Page<T>> {
  const count = await tx
    .createQueryBuilder()
    .select('count(*)', 'total')
    .from(`(${query.clone().orderBy().getQuery()})`, 'rows')
    .setParameters(query.getParameters())
    .getRawOne<{ total: number }>();
  const data = await query
    .offset((page - 1) * pageSize)
    .limit(pageSize)
    .getRawMany<T>();
  return { data, meta: { page, pageSize, total: count?.total ?? 0 } };
}
