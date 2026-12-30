# 4. Post the ledger in the transaction, queue what may wait

Status: accepted, built. Webhooks are the only queued work so far.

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

## How the queue is fed

Webhooks are the first work that may wait. They use an outbox:

1. The transaction that books the change also inserts what happened into `outbox_events`, and one row per receiver into `webhook_deliveries`. [`outbox.ts`](../../src/webhooks/outbox.ts)
2. A worker reads the waiting rows with `FOR UPDATE SKIP LOCKED`, hands them to BullMQ on the Redis that is already here, and marks them only after Redis has accepted them. [`webhook-worker.ts`](../../src/worker/webhook-worker.ts)
3. Receivers treat every message as possibly repeated and use its id as the idempotency key.

Adding a job to Redis directly from the request is the shortcut to avoid. The transaction can roll back after the job was added, or the process can stop after the commit and before the job is added.

[ADR 6](0006-webhook-delivery.md) has what the delivery promises and what it does not.

## Consequences

- Requests that change stock take as long as their database work. That is a handful of extra inserts, the outbox rows included, not a call to another service.
- Nothing slow may be added inside these transactions, because they hold stock locks ([ADR 1](0001-stock-locking.md)).
