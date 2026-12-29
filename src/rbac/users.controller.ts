import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../auth/access.js';
import { type Page, PageOf } from '../common/pagination.js';
import { Ctx, type RequestContext } from '../tenancy/request-context.js';
import { CreateUserDto, UpdateUserDto, UserDto, UserQueryDto } from './rbac.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('Users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  /** List users with their roles. */
  @RequirePermission('user:manage')
  @Get()
  @ApiOkResponse({ type: PageOf(UserDto) })
  list(@Ctx() ctx: RequestContext, @Query() query: UserQueryDto): Promise<Page<UserDto>> {
    return this.users.list(ctx, query);
  }

  /** Create a user. */
  @RequirePermission('user:manage')
  @Post()
  create(@Ctx() ctx: RequestContext, @Body() dto: CreateUserDto): Promise<UserDto> {
    return this.users.create(ctx, dto);
  }

  /** Change a user's name, roles or access. */
  @RequirePermission('user:manage')
  @Patch(':id')
  update(
    @Ctx() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
  ): Promise<UserDto> {
    return this.users.update(ctx, id, dto);
  }
}
