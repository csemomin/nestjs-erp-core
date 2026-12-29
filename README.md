# nestjs-erp-core

The stock core of an ERP backend, built with NestJS, PostgreSQL and Redis. It answers one question carefully: how do you keep stock right when many requests arrive at once and clients retry?

## The problem

Stock looks like simple CRUD until it is used by more than one person.

- Two people sell the last unit in the same second, and stock goes to minus one.
- A client times out and sends the order again, and the goods leave twice.
- Average costs are rounded on every sale, and after a year the stock value no longer matches the books.
- One forgotten `WHERE tenant_id = ?` shows a customer someone else's data.

This project handles each of these in the design and proves it with a test.

## What is built

| Area | Status |
| --- | --- |
| Products, with soft delete and restore | Built |
| Warehouses and stock movements: issue, transfer, adjust | Built |
| Row locking and idempotent stock requests | Built |
| Sign-in, roles and permissions | Built. Roles are seeded; there are no endpoints to manage them yet |
| Audit log | Built for products, warehouses and stock |
| Tenant isolation with row level security | Built |
| Purchase requisition, order and goods receipt with approvals | Not built yet |
| Double-entry ledger posting | Not built yet |
| Continuous integration | Not built yet |

## Architecture

```mermaid
flowchart LR
  client[Client] -->|"JSON over HTTP"| guard

  subgraph api [NestJS API]
    guard["Auth guard: token and permission"] --> controllers[Controllers]
    controllers --> runner[Idempotent runner]
    controllers --> queries[Read queries]
    runner --> services["Inventory, products, warehouses"]
    services --> book["Stock book: the only code that changes stock"]
    services --> audit[Audit log]
    book --> tenant[Tenant transaction]
    audit --> tenant
    queries --> tenant
  end

  guard <-->|"permission cache, refresh tokens, sign-in limits"| redis[(Redis)]
  tenant -->|"role erp_app, row level security"| postgres[(PostgreSQL)]
```

One request that changes stock is one database transaction. The idempotency key, stock rows, movements and audit record are committed together or not at all.

## Key design decisions

- **Lock, then read.** Stock rows are locked in a fixed order before anything is checked. The reasons and the alternatives are in [ADR 1](docs/adr/0001-stock-locking.md).
- **The idempotency key lives in the same transaction as the work.** There is no "in progress" state that a crash could leave behind. A repeated request waits for the first one and gets the same answer. See [`idempotent-runner.ts`](src/idempotency/idempotent-runner.ts).
- **Stock keeps its total value, not a unit cost.** Money is stored in whole minor units, and the last unit takes the rounding remainder. No cent is created or lost. See [`valuation.ts`](src/inventory/valuation.ts).
- **The database enforces the rules that must never break.** The API connects as a role that does not own the tables, so row level security applies to it. That role has no right to update or delete stock movements or audit records.
- **Permissions are checked on every request, not stored in the token.** Taking a role away takes effect within 30 seconds at most. An endpoint without an access rule is refused.
- **Redis holds only what may be lost.** If it is down, permissions come from PostgreSQL. Signing in and refreshing a session stop working until it is back.

## Run it

You need Docker.

```sh
docker compose up
```

This builds the image, applies the migrations, loads two invented companies and starts the API on port 3000. If a port is taken, set `API_PORT`, `POSTGRES_PORT` or `REDIS_PORT`.

| Company | Email | Password | Can |
| --- | --- | --- | --- |
| `larkfield` | `admin@larkfield.example` | `demo-password` | Do everything |
| `larkfield` | `clerk@larkfield.example` | `demo-password` | Issue and transfer stock |
| `larkfield` | `auditor@larkfield.example` | `demo-password` | Read only |
| `brassmoor` | `admin@brassmoor.example` | `demo-password` | Do everything, in another company |

The passwords and secrets in `docker-compose.yml` are for local use only. The API refuses to start in production with the default token secret.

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
| 5,000 random movements neither create nor lose a cent | [`valuation`](src/inventory/valuation.spec.ts) |
| A tenant cannot see or change another tenant's data, even if the code forgets to filter | [`isolation`](test/isolation.e2e-spec.ts) |
| History cannot be changed by the API's database role | [`isolation`](test/isolation.e2e-spec.ts) |
| With Redis down, signed-in users keep working | [`redis-outage`](test/redis-outage.e2e-spec.ts) |
| Every published endpoint except sign-in needs a token | [`contract`](test/contract.e2e-spec.ts) |

To work on the code with Node 22 or later, start the databases with `docker compose up postgres redis`, then use `npm ci`, `npm test` and `npm run test:e2e`.

## What I would do next at scale

- **Split hot rows.** If one product in one warehouse becomes the bottleneck, spread its stock over several bins so that orders lock different rows.
- **Reserve before issuing.** Orders should hold stock with an expiry instead of taking it when payment is still open.
- **Partition the history.** `stock_movements` and `audit_logs` only grow. Monthly partitions keep the indexes small and make archiving cheap.
- **Send reads to a replica.** Lists and reports can live with a short delay. Stock changes cannot.
- **Clean up idempotency keys.** They are kept forever today. A daily job should drop those older than the longest client retry window.

## License

[MIT](LICENSE)
