import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Authorizer } from './authorizer.js';
import { Role, UserRole } from './role.entity.js';
import { User } from './user.entity.js';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([User, Role, UserRole])],
  providers: [Authorizer],
  exports: [Authorizer],
})
export class RbacModule {}
