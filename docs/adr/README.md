# Architecture notes

Short records of the decisions that shape this code: what was chosen, what was not, and what it costs.

| # | Decision | Status |
| --- | --- | --- |
| [1](0001-stock-locking.md) | Lock stock rows before reading them | Built |
| [2](0002-double-entry-ledger.md) | Post every stock event to a double-entry ledger | Built |
| [3](0003-multi-tenancy.md) | One schema for all tenants, separated by row level security | Built |
| [4](0004-sync-or-queue.md) | Post the ledger in the transaction, queue what may wait | Built |
| [5](0005-idempotency-in-postgres.md) | Keep idempotency keys in PostgreSQL | Built |
| [6](0006-webhook-delivery.md) | Deliver webhooks at least once, from an outbox | Built |
