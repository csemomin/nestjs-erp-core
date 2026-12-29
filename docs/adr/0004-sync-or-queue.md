# 4. Post the ledger in the transaction, queue what may wait

Status: accepted. The synchronous part is built. The queue is designed only.

## Context

A goods receipt updates the order, the stock, the ledger and the audit log. Later it may also have to send an email or tell another system. Some of that has to be true at the same moment, and some of it does not.

## Decision

One question decides: **would the data be wrong if this happened a minute later?**

| Work | Later is wrong? | Where |
| --- | --- | --- |
| Stock, ledger entry, order status | Yes | In the transaction |
| Audit record, idempotency key | Yes | In the transaction |
| Email, webhook, search index, report | No | Queue |

Posting the ledger through a queue would make requests shorter, but between the two steps stock and accounts would disagree. A lost or repeated job would make that permanent. Inside one transaction there is nothing to repair.

## Design for the queue, when it is needed

Nothing in this repository sends messages yet, so no queue is included. The first feature that does should use an outbox:

1. Write the message to an `outbox` table in the same transaction as the change.
2. A worker reads new rows with `FOR UPDATE SKIP LOCKED` and hands them to BullMQ on the Redis that is already here.
3. Receivers treat every message as possibly repeated and use its id as the idempotency key.

Adding a job to Redis directly from the request is the shortcut to avoid. The transaction can roll back after the job was added, or the process can stop after the commit and before the job is added.

## Consequences

- Requests that change stock take as long as their database work. That is a few milliseconds of extra inserts, not a call to another service.
- Nothing slow may be added inside these transactions, because they hold stock locks ([ADR 1](0001-stock-locking.md)).
