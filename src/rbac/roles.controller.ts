import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../auth/access.js';
import { Ctx, type RequestContext } from '../tenancy/request-context.js';
import { CreateRoleDto, UpdateRoleDto } from './rbac.dto.js';
import { Role } from './role.entity.js';
import { RolesService } from './roles.service.js';

@ApiTags('Roles')
@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  /** All roles with their permissions. */
  @RequirePermission('user:manage')
  @Get()
  list(@Ctx() ctx: RequestContext): Promise<Role[]> {
    return this.roles.list(ctx);
  }

  /** Create a role. */
  @RequirePermission('user:manage')
  @Post()
  create(@Ctx() ctx: RequestContext, @Body() dto: CreateRoleDto): Promise<Role> {
    return this.roles.create(ctx, dto);
  }

  /** Change a role. Applies to everyone who holds it, from their next request on. */
  @RequirePermission('user:manage')
  @Patch(':id')
  update(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoleDto,
  ): Promise<Role> {
    return this.roles.update(ctx, id, dto);
  }
}
