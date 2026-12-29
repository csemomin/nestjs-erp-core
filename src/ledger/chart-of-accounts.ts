import type { AccountType, SystemAccount } from './account.entity.js';

/** What a new tenant starts with. */
export const DEFAULT_CHART: {
  code: string;
  name: string;
  type: AccountType;
  systemKey: SystemAccount;
}[] = [
  { code: '1200', name: 'Inventory', type: 'ASSET', systemKey: 'INVENTORY' },
  {
    code: '2150',
    name: 'Goods received, not invoiced',
    type: 'LIABILITY',
    systemKey: 'GOODS_RECEIVED_NOT_INVOICED',
  },
  { code: '3900', name: 'Opening balances', type: 'EQUITY', systemKey: 'OPENING_BALANCE' },
  { code: '5000', name: 'Cost of goods sold', type: 'EXPENSE', systemKey: 'COST_OF_GOODS_SOLD' },
  { code: '5300', name: 'Goods for own use', type: 'EXPENSE', systemKey: 'INTERNAL_USE' },
  { code: '5400', name: 'Stock differences', type: 'EXPENSE', systemKey: 'STOCK_DIFFERENCE' },
  { code: '5500', name: 'Damaged stock', type: 'EXPENSE', systemKey: 'STOCK_WRITE_OFF' },
];
