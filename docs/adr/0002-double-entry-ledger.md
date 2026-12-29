# 2. Post every stock event to a double-entry ledger

Status: accepted, built

## Context

Stock has a value, and that value has to agree with the accounts. A common design keeps one total per account and updates it. When the total is wrong, nothing shows when it went wrong or why.

## Decision

Every event that changes the value of stock writes one journal entry. Debits and credits in an entry are always equal, so a value can only move between accounts. It cannot appear or disappear.

| Event | Debit | Credit |
| --- | --- | --- |
| Goods receipt | Inventory | Goods received, not invoiced |
| Sale | Cost of goods sold | Inventory |
| Own use | Goods for own use | Inventory |
| Transfer | Inventory, receiving warehouse | Inventory, sending warehouse |
| Damage | Damaged stock | Inventory |
| Count correction | Inventory or stock differences | The other one |
| Opening balance | Inventory | Opening balances |

The mapping is one pure function, [`posting-rules.ts`](../../src/ledger/posting-rules.ts). Approving an order posts nothing, because until goods arrive nobody owns or owes anything.

Three rules are enforced by PostgreSQL and not only by the code ([migration 7](../../src/database/migrations/0007-ledger.ts)):

- A deferred constraint trigger checks at commit that each entry balances.
- A unique source per entry makes it impossible to post one event twice.
- The API's role may insert and read entries, but not update or delete them.

## Why the value matches exactly

Stock keeps its total value in whole minor units. An issue takes a rounded share, and the last unit takes the remainder. The same number goes to the stock row and to the journal, so the two can be compared for equality instead of "close enough". `GET /ledger/stock-reconciliation` does that per warehouse.

## Alternatives

- **Totals per account only.** Smaller and faster to read, but a wrong total cannot be explained.
- **Work the ledger out from stock movements when needed.** No duplicate data, but then there is nothing independent to compare stock with, and a change in the posting rules would rewrite the past.

## Consequences

- Each stock operation writes a few more rows.
- Balances are sums over all lines. With many years of data that needs a closing balance per month, which is not built.
- There are no manual entries, reversals or closed periods yet. A stock mistake is corrected with another stock movement, which posts its own entry.

## Evidence

[`test/ledger.e2e-spec.ts`](../../test/ledger.e2e-spec.ts) checks the accounts for each stock operation, compares stock with the ledger after 40 parallel operations, and shows that the database refuses an unbalanced entry. [`test/purchasing.e2e-spec.ts`](../../test/purchasing.e2e-spec.ts) does the same for a goods receipt.
