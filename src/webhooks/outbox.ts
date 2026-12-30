import { Injectable } from '@nestjs/common';
import type { Tx } from '../tenancy/tenant-db.js';
import type { EventType } from './webhook-endpoint.entity.js';

/**
 * Notes down that something happened, in the transaction that makes it happen. If that rolls back,
 * nobody is told. If it commits, the rows are there for the worker, whatever happens next.
 *
 * Nothing here talks to Redis or to a receiver, so neither can slow down or fail the request.
 */
@Injectable()
export class Outbox {
  async publish(tx: Tx, type: EventType, data: object): Promise<void> {
    const [{ id }] = await tx.query<[{ id: string }]>(
      `INSERT INTO outbox_events (type, data) VALUES ($1, $2) RETURNING id`,
      [type, JSON.stringify(data)],
    );
    // Row level security limits this to the endpoints of the current tenant.
    await tx.query(
      `INSERT INTO webhook_deliveries (event_id, endpoint_id)
       SELECT $1, id FROM webhook_endpoints WHERE is_active AND $2 = ANY(events)`,
      [id, type],
    );
  }
}
