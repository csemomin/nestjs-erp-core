# 1. Lock stock rows before reading them

Status: accepted, built

## Context

Many requests can take stock from the same shelf at once. Each one reads the quantity, checks that there is enough, works out the value that leaves, and writes the new balance. If two requests read before either writes, both see the last unit and both sell it.

The check covers more than the quantity. The value leaving a shelf depends on the average cost at that moment, and every movement stores the balance after it. All of that has to be calculated from numbers nobody else can change in the meantime.

## Decision

Every change goes through one class, [`StockBook`](../../src/inventory/stock-book.ts). Opening it does this inside the caller's transaction:

1. Insert any missing `stock_levels` rows with zero stock, because a row that does not exist cannot be locked.
2. `SELECT ... FOR UPDATE` all rows of the operation, ordered by product and warehouse.

Only then are quantities checked and values calculated. The locks are released at commit. A second request for the same row waits and then reads the committed balance.

The fixed order is what prevents deadlocks. A transfer from A to B and one from B to A lock the same two rows in the same sequence, so one waits for the other.

Two safety nets sit below the code: a `CHECK (quantity >= 0)` constraint, and a `lock_timeout` of 5 seconds that turns a stuck request into a `503 BUSY` the client can retry with the same Idempotency-Key.

## Alternatives

- **One conditional update** (`UPDATE ... SET quantity = quantity - n WHERE quantity >= n`). Simple and fast, and the right choice when only the quantity matters. Here the statement would also have to compute the cost and the movement's balance, and an operation with 100 lines would still need a fixed order.
- **Optimistic locking with a version column.** Works well when clashes are rare. On a popular product they are the normal case, and each clash means doing the whole request again.
- **`SERIALIZABLE` isolation.** Correct without explicit locks, but every write path then needs a retry loop, including the ones that never touch stock.
- **A lock in Redis.** Adds a second system that has to agree with the database. If the lock expires while the transaction is still running, two requests are inside again.

## Consequences

- Requests for one product in one warehouse run one after another. Requests for different rows do not wait for each other.
- Throughput on a single hot row is limited by how long a transaction holds the lock, so nothing slow, such as a call to another service, may happen inside it.
- Products and warehouses are share-locked first, so neither can be deleted while stock is moving on it.

## Evidence

[`test/stock-concurrency.e2e-spec.ts`](../../test/stock-concurrency.e2e-spec.ts) runs against a real PostgreSQL: 50 parallel orders for 20 units, 10 identical requests at once, and 30 opposite transfers over the same rows.

The tests were also checked by breaking the code. Without `FOR UPDATE`, three of them fail. Without the fixed lock order, the opposite transfers fail.
