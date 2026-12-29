import { Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { hashPassword } from '../auth/password.js';
import { contains, type Page, paginate } from '../common/pagination.js';
import { Problem } from '../common/problem.js';
import type { RequestContext } from '../tenancy/request-context.js';
import { TenantDb, type Tx } from '../tenancy/tenant-db.js';
import { Authorizer } from './authorizer.js';
import type { CreateUserDto, UpdateUserDto, UserDto, UserQueryDto } from './rbac.dto.js';
import { Role, UserRole } from './role.entity.js';
import { User } from './user.entity.js';

@Injectable()
export class UsersService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    private readonly authorizer: Authorizer,
  ) {}

  list(ctx: RequestContext, query: UserQueryDto): Promise<Page<UserDto>> {
    return this.db.read(ctx, async (tx) => {
      const users = tx.createQueryBuilder(User, 'user').orderBy('user.email', 'ASC');
      if (query.search) {
        users.andWhere('(user.name ILIKE :term OR user.email ILIKE :term)', {
          term: contains(query.search),
        });
      }
      const page = await paginate(users, query);
      return { ...page, data: await withRoles(tx, page.data) };
    });
  }

  async create(ctx: RequestContext, dto: CreateUserDto): Promise<UserDto> {
    // Hashing is slow on purpose, so it happens before the transaction starts.
    const passwordHash = await hashPassword(dto.password);
    return this.db.write(ctx, async (tx) => {
      const { id } = await tx.save(
        tx.create(User, { email: dto.email, name: dto.name, passwordHash }),
      );
      await setRoles(tx, id, dto.roleIds);
      const user = await load(tx, id);
      await this.audit.record(tx, ctx, { action: 'user.create', entityId: id, after: user });
      return user;
    });
  }

  async update(ctx: RequestContext, id: string, dto: UpdateUserDto): Promise<UserDto> {
    if (id === ctx.userId && (dto.isActive === false || dto.roleIds)) {
      throw Problem.conflict('OWN_ACCOUNT', 'Someone else has to change your own access');
    }
    const user = await this.db.write(ctx, async (tx) => {
      await tx.findOne(User, { where: { id }, lock: { mode: 'pessimistic_write' } });
      const before = await load(tx, id);
      await tx.update(User, id, {
        name: dto.name ?? before.name,
        isActive: dto.isActive ?? before.isActive,
      });
      if (dto.roleIds) await setRoles(tx, id, dto.roleIds);
      const after = await load(tx, id);
      await this.audit.record(tx, ctx, { action: 'user.update', entityId: id, before, after });
      return after;
    });
    await this.authorizer.forget(ctx.tenantId, [id]);
    return user;
  }
}

async function load(tx: Tx, id: string): Promise<UserDto> {
  const user = await tx.findOneBy(User, { id });
  if (!user) throw Problem.notFound('User', id);
  const [loaded] = await withRoles(tx, [user]);
  return loaded!;
}

async function withRoles(tx: Tx, users: User[]): Promise<UserDto[]> {
  const rows = await tx.query<{ userId: string; id: string; name: string }[]>(
    `SELECT ur.user_id AS "userId", r.id, r.name
       FROM user_roles ur JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = ANY($1) ORDER BY r.name`,
    [users.map((user) => user.id)],
  );
  return users.map(({ id, email, name, isActive, createdAt }) => ({
    id,
    email,
    name,
    isActive,
    createdAt,
    roles: rows.filter((row) => row.userId === id).map((row) => ({ id: row.id, name: row.name })),
  }));
}

async function setRoles(tx: Tx, userId: string, roleIds: string[]): Promise<void> {
  if ((await tx.countBy(Role, { id: In(roleIds) })) !== roleIds.length) {
    throw Problem.unprocessable('UNKNOWN_REFERENCE', 'Role does not exist');
  }
  await tx.delete(UserRole, { userId });
  if (roleIds.length > 0) {
    await tx.insert(
      UserRole,
      roleIds.map((roleId) => ({ userId, roleId })),
    );
  }
}
