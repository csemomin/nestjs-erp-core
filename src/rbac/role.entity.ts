import { ApiProperty } from '@nestjs/swagger';
import { Column, CreateDateColumn, Entity, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';
import { PERMISSIONS, type Permission } from './permissions.js';

@Entity('roles')
export class Role {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('text')
  name: string;

  /** System roles cannot be edited, so a tenant cannot lock itself out. */
  @Column('boolean', { default: false })
  isSystem: boolean;

  @ApiProperty({ enum: PERMISSIONS, enumName: 'Permission', isArray: true })
  @Column('text', { array: true })
  permissions: Permission[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

@Entity('user_roles')
export class UserRole {
  @PrimaryColumn('uuid')
  userId: string;

  @PrimaryColumn('uuid')
  roleId: string;
}
