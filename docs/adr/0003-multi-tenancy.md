# 3. One schema for all tenants, separated by row level security

Status: accepted, built

## Context

Several companies use the same installation. The worst possible bug is showing one company the data of another, and one forgotten `WHERE` clause is enough to cause it.

## Decision

All tenants share the tables. Every tenant table has a `tenant_id`, and PostgreSQL row level security filters on it.

- [`TenantDb`](../../src/tenancy/tenant-db.ts) is the only way to tenant data. It opens a transaction and sets the tenant for that transaction only, so a pooled connection never carries a tenant into the next request.
- If the tenant is not set, the policy compares with `NULL` and returns no rows. Forgetting it shows an empty list, not everyone's data.
- The API connects as `erp_app`, which does not own the tables. Owners and superusers skip row level security, so migrations use a different role.
- Foreign keys include the tenant, for example `(tenant_id, product_id)`. Rows of two tenants cannot be linked, even by a bug.

## Alternatives

- **A database per tenant.** The strongest separation, and the right choice for a few large customers with their own backup or location rules. With many small tenants, every migration and connection pool is multiplied by the number of tenants.
- **A schema per tenant.** Has most of the same migration cost with less separation.
- **Filtering in the application only.** Works until someone forgets it.

## Consequences

- Every read runs in a transaction. That costs a few extra round trips to the database.
- A very large tenant shares tables and indexes with small ones. Moving it to its own database is possible, because all its rows carry its id, but the tooling is not built.
- `tenants` is the one table without a policy, since sign-in has to find the company first. It holds a name, a short name and a currency.

## Evidence

[`test/isolation.e2e-spec.ts`](../../test/isolation.e2e-spec.ts) goes around the application and queries as `erp_app` directly. It also fails if a table with a `tenant_id` is ever added without a policy.
