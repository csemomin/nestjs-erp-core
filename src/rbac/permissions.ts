/** Every permission the code checks. Roles are data; permissions are code. */
export const PERMISSIONS = [
  'product:read',
  'product:write',
  'warehouse:read',
  'warehouse:write',
  'stock:read',
  'stock:issue',
  'stock:transfer',
  'stock:adjust',
  'supplier:read',
  'supplier:write',
  'requisition:read',
  'requisition:create',
  'requisition:approve',
  'purchase_order:read',
  'purchase_order:create',
  'purchase_order:approve',
  'goods_receipt:create',
  'approval_rule:manage',
  'ledger:read',
  'audit:read',
  'user:manage',
  'webhook:read',
  'webhook:manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];
