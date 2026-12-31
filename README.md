# nestjs-erp-core

An ERP backend for stock and purchasing, built with NestJS, PostgreSQL and Redis. It answers one question carefully: how do stock and books stay right when many people work at once, clients retry and other systems fail?

[![CI](https://github.com/csemomin/nestjs-erp-core/actions/workflows/ci.yml/badge.svg)](https://github.com/csemomin/nestjs-erp-core/actions/workflows/ci.yml)

![Dashboard of the admin screens that use this API](https://raw.githubusercontent.com/csemomin/erp-web-nextjs/main/docs/screenshots/dashboard.png)

The screens are in [erp-web-nextjs](https://github.com/csemomin/erp-web-nextjs). A recorded walkthrough of approval and goods receiving is in that repository.

## Review guide

If you have about ten minutes, read these first:

1. Stock locking: [`src/inventory/stock-book.ts`](src/inventory/stock-book.ts), [ADR 1](docs/adr/0001-stock-locking.md), [`test/stock-concurrency.e2e-spec.ts`](test/stock-concurrency.e2e-spec.ts)
2. Ledger posting: [`src/ledger/posting-rules.ts`](src/ledger/posting-rules.ts), [ADR 2](docs/adr/0002-double-entry-ledger.md), [`test/ledger.e2e-spec.ts`](test/ledger.e2e-spec.ts)
3. Signed webhooks: [`src/webhooks/outbox.ts`](src/webhooks/outbox.ts), [ADR 6](docs/adr/0006-webhook-delivery.md), [`test/webhooks.e2e-spec.ts`](test/webhooks.e2e-spec.ts)

This is a public personal project. The companies, people and goods are invented. It is not work delivered for an employer or a client.

## The problem

Stock looks like simple CRUD until more than one person uses it.

- Two people sell the last unit in the same second, and stock goes to minus one.
- A client times out and sends the goods receipt again, and the delivery is booked twice.
- Average costs are rounded on every sale, and after a year the stock value no longer matches the books.
- A buyer approves their own order.
- Another system has to hear about each delivery. It is down when the goods arrive, and nobody tells it later.
- One forgotten `WHERE tenant_id = ?` shows a customer someone else's data.

This project handles each of these in the design and proves it with a test.

## What is built

| Area | Status |
| --- | --- |
| Products, warehouses, suppliers, with soft delete | Built |
| Stock per warehouse: issue, transfer, adjust, full history | Built |
| Purchase requisition, purchase order, goods receipt | Built |
| Approval steps by amount and role | Built |
| Double-entry ledger, posted for every change in stock value | Built |
| Users, roles and permissions | Built |
| Audit log, idempotent requests, tenant isolation | Built |
| Signed webhooks with an outbox, a queue, retries and a delivery log | Built |
| Supplier invoices, reversals, closed periods, emails | Not built |

## Architecture

```mermaid
flowchart LR
  client[Client] -->|"JSON over HTTP"| guard

  subgraph api [NestJS API]
    guard["Auth guard: token and permission"] --> controllers[Controllers]
    controllers --> runner[Idempotent runner]
    controllers --> queries[Read queries]
    runner --> purchasing["Purchasing and approvals"]
    runner --> inventory[Inventory]
    purchasing -->|"goods receipt"| inventory
    inventory --> book["Stock book: the only code that changes stock"]
    inventory --> ledger[Ledger posting]
    book --> tenant[Tenant transaction]
    ledger --> tenant
    purchasing --> outbox["Outbox: events, in the same transaction"]
    inventory --> outbox
    outbox --> tenant
    purchasing --> tenant
    queries --> tenant
  end

  guard <-->|"permission cache, refresh tokens, sign-in limits"| redis[(Redis)]
  tenant -->|"role erp_app, row level security"| postgres[(PostgreSQL)]
  postgres -->|"waiting deliveries, role erp_worker"| worker[Webhook worker]
  worker <-->|"BullMQ: retries and delays"| redis
  worker -->|"signed HTTP POST"| receiver["Another company's system"]
```

From request to books:

```mermaid
sequenceDiagram
  actor Buyer
  actor Manager
  actor Finance
  actor Clerk
  participant API
  participant Worker
  participant Receiver
  Buyer->>API: Requisition, then submit
  Manager->>API: Approve
  Buyer->>API: Purchase order, then submit
  Manager->>API: Approve step 1
  Finance->>API: Approve step 2, from 1,000.00 on
  Clerk->>API: Goods receipt with an Idempotency-Key
  Note over API: One transaction: receipt, stock, journal entry, audit record, outbox event, key
  API-->>Clerk: Received, stock and ledger updated
  Note over Worker: Finds the event and tries until the receiver accepts it
  Worker->>Receiver: goods_receipt.posted, signed
```

## Key design decisions

The [architecture notes](docs/adr/README.md) have the reasons, the alternatives and the costs.

- **Lock, then read.** Stock rows are locked in a fixed order before anything is checked. [ADR 1](docs/adr/0001-stock-locking.md)
- **Stock and ledger change together.** Each stock event writes a balanced journal entry in the same transaction, and PostgreSQL checks the balance at commit. [ADR 2](docs/adr/0002-double-entry-ledger.md)
- **No cent is lost to rounding.** Stock keeps its total value in whole minor units, and the last unit takes the remainder. [`valuation.ts`](src/inventory/valuation.ts)
- **Tenants are separated by the database.** Row level security filters every tenant table, also when the code forgets to. [ADR 3](docs/adr/0003-multi-tenancy.md)
- **The idempotency key is committed with the work.** A crash cannot leave one without the other. [ADR 5](docs/adr/0005-idempotency-in-postgres.md)
- **An event is stored with the change and delivered at least once.** A worker sends it later, so a slow receiver or a Redis outage never holds up a goods receipt. [ADR 6](docs/adr/0006-webhook-delivery.md)
- **Approvals need different people.** Nobody decides on their own document or takes two steps of the same one. [`approvals.service.ts`](src/approvals/approvals.service.ts)
- **Permissions are checked on every request, not stored in the token.** A change of role applies from the next request on. An endpoint without an access rule is refused.
- **History cannot be edited.** The API's database role has no right to update or delete movements, journal entries or audit records.

## Run it

You need Docker.

```sh
docker compose up
```

This builds the image, applies the migrations, loads two invented companies and starts the API on port 3000, a webhook worker and a small webhook receiver. If a port is taken, set `API_PORT`, `POSTGRES_PORT` or `REDIS_PORT`.

| Company | Email | Password | Can |
| --- | --- | --- | --- |
| `larkfield` | `admin@larkfield.example` | `demo-password` | Everything except approve |
| `larkfield` | `clerk@larkfield.example` | `demo-password` | Receive, issue and transfer stock |
| `larkfield` | `buyer@larkfield.example` | `demo-password` | Request and order goods |
| `larkfield` | `manager@larkfield.example` | `demo-password` | Approve requisitions and the first step of orders |
| `larkfield` | `finance@larkfield.example` | `demo-password` | Approve the second step, from 1,000.00 on |
| `larkfield` | `auditor@larkfield.example` | `demo-password` | Read only |
| `brassmoor` | `admin@brassmoor.example` | `demo-password` | Work in another company |

The demo data has an order waiting for each approver and one that is partly delivered. To start over, run `docker compose down --volumes`. Do that too when your demo data is from version 0.1.0, because the demo receiver is registered together with the demo data.

For a public demo, start it with `READ_ONLY=true`. Everyone can still sign in and look around, but the API answers every change with 403 and the code `READ_ONLY`, and its database transactions are read only as well.

The passwords and secrets in `docker-compose.yml` are for local use only. The API refuses to start in production with the default token secret.

## Webhooks

The demo data contains a goods receipt, so a webhook has already arrived when the stack is up:

```sh
docker compose logs receiver
```

The administrator can register more endpoints with `POST /api/v1/webhook-endpoints`, for `goods_receipt.posted`, `purchase_order.approved` and `stock.adjusted`. The answer shows the signing secret once. The format follows [Standard Webhooks](https://www.standardwebhooks.com), and [`receiver.ts`](src/receiver/receiver.ts) is a complete example of the other side.

What happens when it fails, each with a test in [`webhooks`](test/webhooks.e2e-spec.ts):

| Failure | What happens |
| --- | --- |
| The transaction rolls back | Nothing is sent |
| The worker is down when the goods arrive | The event waits in PostgreSQL and is sent after the restart |
| Redis is down | The goods receipt still succeeds, and the event is sent when Redis is back |
| Redis loses its data | Waiting deliveries are queued again after ten minutes |
| The worker stops before it can note a success | The event is sent again with the same id, and the receiver ignores the repeat |
| Two workers run at once | Every event is still handled once |
| The receiver answers 500 or does not answer | Ten attempts over 40 to 90 minutes, with growing and partly random waits |
| All attempts fail | The delivery is `DEAD`, stays in the log and can be sent again |
| Somebody changes a message or replays an old one | The receiver refuses it |
| An endpoint points into our own network | Refused when it is saved, and again before each attempt |

## API docs

- Swagger UI: <http://localhost:3000/docs> while the stack is running
- The contract as a file: [`openapi.json`](openapi.json)

Errors are [problem+json](https://www.rfc-editor.org/rfc/rfc9457) documents with a stable `code`, such as `INSUFFICIENT_STOCK`.

## Tests

```sh
docker compose run --rm --build test
```

This runs the unit tests and then the end-to-end tests against real PostgreSQL and Redis. What they show:

| Claim | Test |
| --- | --- |
| 50 parallel orders for 20 units sell exactly 20 | [`stock-concurrency`](test/stock-concurrency.e2e-spec.ts) |
| 10 identical requests at once move the stock once | [`stock-concurrency`](test/stock-concurrency.e2e-spec.ts) |
| Opposite transfers of the same products do not deadlock | [`stock-concurrency`](test/stock-concurrency.e2e-spec.ts) |
| Stock value and ledger are equal after 40 parallel operations | [`ledger`](test/ledger.e2e-spec.ts) |
| The database refuses a journal entry that does not balance | [`ledger`](test/ledger.e2e-spec.ts) |
| Without the role, or on your own document, an approval is refused | [`purchasing`](test/purchasing.e2e-spec.ts) |
| Racing buyers and deliveries never exceed what was approved or ordered | [`purchasing`](test/purchasing.e2e-spec.ts) |
| A tenant cannot see or change another tenant's data, even if the code forgets to filter | [`isolation`](test/isolation.e2e-spec.ts) |
| A permission that is taken away stops working on the next request | [`rbac`](test/rbac.e2e-spec.ts) |
| 5,000 random movements neither create nor lose a cent | [`valuation`](src/inventory/valuation.spec.ts) |
| With Redis down, signed-in users keep working | [`redis-outage`](test/redis-outage.e2e-spec.ts) |
| In read-only mode every endpoint that changes something is refused, and so is the database behind it | [`read-only`](test/read-only.e2e-spec.ts) |
| Webhooks survive a stopped worker, a Redis outage and a failing receiver | [`webhooks`](test/webhooks.e2e-spec.ts) |
| The webhook signature equals the one of the Standard Webhooks library | [`signature`](src/webhooks/signature.spec.ts) |
| Every published endpoint except sign-in needs a token | [`contract`](test/contract.e2e-spec.ts) |

[GitHub Actions](.github/workflows/ci.yml) runs all of them, checks that `openapi.json` matches the code, starts the stack with `docker compose up` and waits for the first webhook.

To work on the code with Node 22 or later, start the databases with `docker compose up postgres redis`, then use `npm ci`, `npm test` and `npm run test:e2e`.

## What I would do next at scale

- **Split hot rows.** If one product in one warehouse becomes the bottleneck, spread its stock over several bins so that orders lock different rows.
- **Reserve before issuing.** Orders should hold stock with an expiry instead of taking it when payment is still open.
- **Partition the history.** Movements, journal lines and audit records only grow. Monthly partitions keep the indexes small and make archiving cheap.
- **Close periods.** The trial balance adds up every line. A stored closing balance per month would keep it fast and stop postings into a closed month.
- **Send reads to a replica.** Lists and reports can live with a short delay. Stock changes cannot.
- **Clean up.** Idempotency keys, events and delivered webhooks are kept forever today. A daily job should drop the old ones.
- **Encrypt webhook secrets** with a key from a key management service, and accept the old secret for a day after a rotation.

## Limitations

Supplier invoices, reversals, closed accounting periods and emails are not built. Idempotency keys, events and delivered webhooks are kept forever. A reader can run the stack with `docker compose up` and the tests with `docker compose run --rm --build test`. There is no hosted demo.

## License

[MIT](LICENSE)
