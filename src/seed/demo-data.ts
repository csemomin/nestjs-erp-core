import { PERMISSIONS, type Permission } from '../rbac/permissions.js';

/**
 * Invented companies, people and goods. Nothing here comes from a real business. Addresses use the
 * reserved .example domain, so no mail can ever reach anyone.
 */
export const DEMO_PASSWORD = 'demo-password';

const readAll = PERMISSIONS.filter((permission) => permission.endsWith(':read'));

export const ROLES: { name: string; isSystem?: boolean; permissions: readonly Permission[] }[] = [
  { name: 'Administrator', isSystem: true, permissions: PERMISSIONS },
  {
    name: 'Warehouse clerk',
    permissions: [
      'product:read',
      'warehouse:read',
      'supplier:read',
      'purchase_order:read',
      'stock:read',
      'stock:issue',
      'stock:transfer',
      'goods_receipt:create',
    ],
  },
  {
    name: 'Buyer',
    permissions: [
      ...readAll.filter(
        (permission) => !['ledger:read', 'audit:read', 'webhook:read'].includes(permission),
      ),
      'supplier:write',
      'requisition:create',
      'purchase_order:create',
    ],
  },
  {
    name: 'Purchasing manager',
    permissions: [...readAll, 'requisition:approve', 'purchase_order:approve'],
  },
  { name: 'Finance controller', permissions: [...readAll, 'purchase_order:approve'] },
  { name: 'Auditor', permissions: readAll },
];

/** Orders from this amount on need finance as well. In minor units: 1,000.00. */
export const FINANCE_LIMIT_MINOR = 100_000;

export interface DemoCompany {
  slug: string;
  name: string;
  currency: string;
  users: { email: string; name: string; role: string }[];
  warehouses: { code: string; name: string }[];
  suppliers: { code: string; name: string; email: string }[];
  products: { sku: string; name: string; unit: string; reorderLevel: number; costMinor: number }[];
}

export const COMPANIES: DemoCompany[] = [
  {
    slug: 'larkfield',
    name: 'Larkfield Workshop Supply',
    currency: 'EUR',
    users: [
      { email: 'admin@larkfield.example', name: 'Ada Admin', role: 'Administrator' },
      { email: 'clerk@larkfield.example', name: 'Cleo Clerk', role: 'Warehouse clerk' },
      { email: 'buyer@larkfield.example', name: 'Boris Buyer', role: 'Buyer' },
      { email: 'manager@larkfield.example', name: 'Mara Manager', role: 'Purchasing manager' },
      { email: 'finance@larkfield.example', name: 'Finn Finance', role: 'Finance controller' },
      { email: 'auditor@larkfield.example', name: 'Audrey Auditor', role: 'Auditor' },
    ],
    warehouses: [
      { code: 'DOCK', name: 'Dockside distribution centre' },
      { code: 'HILL', name: 'Hillcrest depot' },
    ],
    suppliers: [
      { code: 'OAKHAM', name: 'Oakham Fasteners', email: 'orders@oakham.example' },
      { code: 'GLOW', name: 'Glowmere Lighting', email: 'sales@glowmere.example' },
    ],
    products: [
      {
        sku: 'LMP-0420',
        name: 'Folding work lamp',
        unit: 'piece',
        reorderLevel: 25,
        costMinor: 1_850,
      },
      {
        sku: 'GLV-0110',
        name: 'Grip gloves, medium',
        unit: 'pair',
        reorderLevel: 80,
        costMinor: 320,
      },
      { sku: 'TPE-0300', name: 'Cloth tape, 50 m', unit: 'roll', reorderLevel: 60, costMinor: 475 },
      {
        sku: 'BIT-0075',
        name: 'Drill bit set, 13 pieces',
        unit: 'set',
        reorderLevel: 15,
        costMinor: 2_390,
      },
      {
        sku: 'CRT-0900',
        name: 'Stacking crate, 45 l',
        unit: 'piece',
        reorderLevel: 40,
        costMinor: 999,
      },
      { sku: 'SCW-0440', name: 'Wood screws 4x40', unit: 'box', reorderLevel: 100, costMinor: 610 },
    ],
  },
  {
    slug: 'brassmoor',
    name: 'Brassmoor Garden Trade',
    currency: 'GBP',
    users: [{ email: 'admin@brassmoor.example', name: 'Bram Admin', role: 'Administrator' }],
    warehouses: [{ code: 'BARN', name: 'The old barn' }],
    suppliers: [{ code: 'CLAY', name: 'Claymere Pottery', email: 'hello@claymere.example' }],
    products: [
      {
        sku: 'LMP-0420',
        name: 'Greenhouse lamp',
        unit: 'piece',
        reorderLevel: 10,
        costMinor: 3_100,
      },
      { sku: 'POT-0025', name: 'Clay pot, 25 cm', unit: 'piece', reorderLevel: 50, costMinor: 280 },
    ],
  },
];
