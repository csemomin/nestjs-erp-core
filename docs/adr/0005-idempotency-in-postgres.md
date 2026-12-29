# 5. Keep idempotency keys in PostgreSQL

Status: accepted, built

## Context

Networks fail after the server has done its work and before the client hears about it. The client can only try again, and a second goods receipt or stock issue would be real money.

## Decision

Every request that creates a document or moves stock must send an `Idempotency-Key`. [`IdempotentRunner`](../../src/idempotency/idempotent-runner.ts) inserts the key as the first statement of the same transaction that does the work, and stores the answer as the last one.

- **Repeated later:** the key is there, so the stored answer is returned with `Idempotent-Replayed: true`.
- **Repeated at the same time:** the second insert waits on the unique index until the first request commits, and then returns its answer.
- **The first one failed:** the key was rolled back together with the work, so the same key can be used again.
- **Same key, different content:** refused with `422`, because it is a bug in the client.

Submit, approve, reject and cancel do not need a key. They lock the document and check its status, so the second call gets a `409`.

## Alternatives

- **Keys in Redis with an expiry.** The usual choice, and fast. But Redis and PostgreSQL cannot commit together. If the process stops between the two, there is either a key without its work, which blocks the retry, or work without its key, which allows a duplicate.
- **A natural key,** such as the supplier's delivery note number. Good as an extra check, but not every request has one.

## Consequences

- A repeated request holds a database connection while it waits. A lock timeout of 5 seconds limits that.
- Error answers are not stored. A retry after "not enough stock" is checked again, which is what a client expects once stock has arrived.
- Keys are never deleted today. A daily job should remove those older than the longest time a client may retry.

## Evidence

[`test/stock-concurrency.e2e-spec.ts`](../../test/stock-concurrency.e2e-spec.ts) and [`test/purchasing.e2e-spec.ts`](../../test/purchasing.e2e-spec.ts) send identical requests in parallel and count the results.
