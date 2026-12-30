# 6. Deliver webhooks at least once, from an outbox

Status: accepted, built

## Context

Other systems want to know when goods arrive, an order is approved or stock is corrected. They are run by other people, so they are slow, down or wrong some of the time. That must never hold up or lose a goods receipt, and a receiver must be able to tell our messages from somebody else's.

## Decision

**Every event is delivered at least once.** It is stored with the change and tried until the receiver answers with a 2xx status or ten attempts have failed. Then it is `DEAD`, stays in the log and can be sent again by hand.

**Not exactly once, because nobody can promise that over HTTP.** If the worker stops after the receiver has answered and before it has noted the answer, it cannot know what happened. It can send again, and risk a repeat, or not send again, and risk a loss. A repeat is the one that a receiver can recognize: `webhook-id` is the event's id and stays the same.

**PostgreSQL holds the truth, Redis holds work in progress.** BullMQ does the waiting between attempts and shares the work among workers. If Redis loses its data, deliveries that are still waiting are added again after ten minutes.

**Messages are signed the way [Standard Webhooks](https://www.standardwebhooks.com) describes,** so receivers can use an existing library. The signature is an HMAC-SHA256 over id, timestamp and body. A receiver refuses a timestamp older than five minutes. Someone who recorded a request can neither send it again later nor give it a new timestamp.

**We never call our own network.** The tenant picks the URL and our server makes the request, so a careless version would let a tenant reach internal machines. The address is checked when the endpoint is saved and again before each attempt, the connection goes to exactly the address that was checked, and redirects are not followed.

**The worker has its own database role.** It has to see all tenants, so it may see only the three webhook tables. The API may write an endpoint's secret but has no right to read it.

## Alternatives

- **Call the receiver in the request.** Simple, but then stock rows stay locked for as long as somebody else's server takes to answer.
- **Kafka.** Right when several teams read the same stream at their own pace, read it again from the start, or need the events of one order in sequence. Here one worker makes HTTP calls. A second system to run would buy nothing, and the outbox would still be needed in front of it.
- **[`@nestjs/outbox`](https://docs.nestjs.com/reliability/outbox),** the official package, 1.0 since December 2026. For one consumer per event I would take it. Here it does not fit well: its tables have no tenant, so row level security could not protect them, and it deletes a message once it is published, while tenants need a log per receiver. We would run its tables next to our own and gain little.
- **Only PostgreSQL, without BullMQ.** Possible, with a `next_attempt_at` column. BullMQ already has the delays, the random spread and the recovery of jobs whose worker died.

## Consequences

- Receivers must ignore an id they have handled. [`receiver.ts`](../../src/receiver/receiver.ts) shows how.
- Events can arrive out of order, because a failed one waits while later ones pass. Receivers should look at the data, not at the order of arrival.
- An event arrives up to a second late, because the worker looks for new rows once a second.
- Each endpoint adds one insert to the transaction. That is fine for a few endpoints per company. With hundreds, the worker should create these rows from the event instead.
- Secrets are stored readable, because signing needs them. Only the worker's role can read them. In production they should also be encrypted with a key from a key management service.
- Events and deliveries are never deleted today.

## Evidence

[`test/webhooks.e2e-spec.ts`](../../test/webhooks.e2e-spec.ts) stops workers, cuts the connection to Redis, deletes jobs and lets receivers fail, all against real PostgreSQL and Redis.
