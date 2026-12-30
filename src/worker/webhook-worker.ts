import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { type Job, Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import pg from 'pg';
import { sign } from '../webhooks/signature.js';
import { resolveTarget } from '../webhooks/target.js';
import type { WorkerOptions } from './options.js';
import { post } from './post.js';

const QUEUE = 'webhooks';
const BATCH = 100;

interface PendingDelivery {
  status: string;
  event_id: string;
  type: string;
  data: object;
  created_at: Date;
  url: string;
  secret: string;
  is_active: boolean;
}

/**
 * Two jobs in one process. `handOver` moves waiting deliveries from PostgreSQL to the queue, and
 * `deliver` takes them from the queue and calls the receiver. PostgreSQL holds the truth. Redis
 * only holds work in progress, so losing it loses time and no events.
 *
 * Run as many of these as needed: two workers never hand over the same row, and BullMQ gives each
 * job to one of them.
 */
export class WebhookWorker {
  private readonly logger = new Logger(WebhookWorker.name);
  private readonly db: pg.Pool;
  private readonly redis: Redis;
  private readonly queue: Queue;
  private readonly worker: Worker;
  private readonly stopping = new AbortController();
  private readonly loop: Promise<void>;

  constructor(private readonly options: WorkerOptions) {
    const warn = (error: Error) => this.logger.warn(error.message);
    this.db = new pg.Pool({ connectionString: options.databaseUrl }).on('error', warn);
    // Adding to the queue fails at once while Redis is down, so no database row stays locked.
    this.redis = new Redis(options.redisUrl, {
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      commandTimeout: 5_000,
    }).on('error', warn);
    this.queue = new Queue(QUEUE, { connection: this.redis }).on('error', warn);
    // BullMQ wants the connection that waits for jobs to keep trying forever.
    this.worker = new Worker(QUEUE, (job) => this.deliver(job), {
      connection: { url: options.redisUrl, maxRetriesPerRequest: null },
      concurrency: 10,
    }).on('error', warn);
    this.loop = this.poll();
  }

  /** Finishes what is running and starts nothing new. */
  async stop(): Promise<void> {
    this.stopping.abort();
    await this.loop;
    await this.worker.close();
    await this.queue.close();
    this.redis.disconnect();
    await this.db.end();
  }

  private async poll(): Promise<void> {
    const { signal } = this.stopping;
    while (!signal.aborted) {
      const handedOver = await this.handOver().catch((error: Error) => {
        this.logger.warn(`Nothing handed over, trying again: ${error.message}`);
        return 0;
      });
      if (handedOver < BATCH) {
        await sleep(this.options.pollMs, undefined, { signal }).catch(() => undefined);
      }
    }
  }

  /**
   * The rows are marked only after Redis has accepted the jobs. If this process stops in between,
   * the transaction rolls back and the next round adds them again. The delivery id is the job id,
   * and BullMQ ignores a job it already has.
   *
   * Rows that were handed over long ago and are still pending are added again as well. Usually
   * that changes nothing. If Redis has lost its data, it brings the jobs back.
   */
  private async handOver(): Promise<number> {
    if (this.redis.status !== 'ready') return 0;
    const tx = await this.db.connect();
    try {
      await tx.query('BEGIN');
      const { rows } = await tx.query<{ id: string }>(
        `SELECT id FROM webhook_deliveries
          WHERE status = 'PENDING'
            AND (queued_at IS NULL OR queued_at < now() - interval '10 minutes')
          ORDER BY id LIMIT ${BATCH}
            FOR UPDATE SKIP LOCKED`,
      );
      if (rows.length > 0) {
        const ids = rows.map((row) => row.id);
        await this.queue.addBulk(ids.map((id) => this.jobFor(id)));
        await tx.query(`UPDATE webhook_deliveries SET queued_at = now() WHERE id = ANY($1)`, [ids]);
      }
      await tx.query('COMMIT');
      return rows.length;
    } catch (error) {
      await tx.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      tx.release();
    }
  }

  private jobFor(id: string) {
    const { attempts, retryDelayMs } = this.options;
    return {
      name: 'deliver',
      data: { id },
      opts: {
        jobId: id,
        attempts,
        // Up to half of each wait is random, so that failed deliveries do not all return at once.
        backoff: { type: 'exponential', delay: retryDelayMs, jitter: 0.5 },
        // The log is in PostgreSQL. A finished job must be gone, or a resend would be ignored.
        removeOnComplete: true,
        removeOnFail: true,
      },
    };
  }

  /** Throwing tells BullMQ to try again later, until the attempts are used up. */
  private async deliver(job: Job<{ id: string }>): Promise<void> {
    const { id } = job.data;
    const { rows } = await this.db.query<PendingDelivery>(
      `SELECT delivery.status, delivery.event_id, event.type, event.data, event.created_at,
              endpoint.url, endpoint.secret, endpoint.is_active
         FROM webhook_deliveries delivery
         JOIN outbox_events event ON event.id = delivery.event_id
         JOIN webhook_endpoints endpoint ON endpoint.id = delivery.endpoint_id
        WHERE delivery.id = $1`,
      [id],
    );
    const [delivery] = rows;
    // An earlier run of this job may have finished it and stopped before it could tell Redis.
    if (delivery?.status !== 'PENDING') return;
    if (!delivery.is_active) {
      return this.record(id, 'DEAD', null, 'The endpoint is switched off');
    }

    const { statusCode, error } = await this.send(delivery);
    if (!error) return this.record(id, 'DELIVERED', statusCode, null);

    const lastAttempt = job.attemptsMade + 1 >= this.options.attempts;
    await this.record(id, lastAttempt ? 'DEAD' : 'PENDING', statusCode, error);
    this.logger.warn(`${delivery.type} ${delivery.event_id}: ${error}`);
    throw new Error(error);
  }

  private async send(
    delivery: PendingDelivery,
  ): Promise<{ statusCode: number | null; error: string | null }> {
    const { type, created_at: timestamp, data } = delivery;
    const body = JSON.stringify({ type, timestamp, data });
    try {
      const target = await resolveTarget(delivery.url, this.options.trustedHosts);
      const headers = { ...sign(delivery.secret, delivery.event_id, body) };
      const statusCode = await post(target, headers, body, this.options.timeoutMs);
      const accepted = statusCode >= 200 && statusCode < 300;
      return { statusCode, error: accepted ? null : `The receiver answered ${statusCode}` };
    } catch (error) {
      return { statusCode: null, error: (error as Error).message };
    }
  }

  private async record(
    id: string,
    status: 'PENDING' | 'DELIVERED' | 'DEAD',
    statusCode: number | null,
    error: string | null,
  ): Promise<void> {
    await this.db.query(
      `UPDATE webhook_deliveries
          SET status = $2, last_status_code = $3, last_error = $4, attempts = attempts + 1,
              delivered_at = CASE WHEN $2 = 'DELIVERED' THEN now() END
        WHERE id = $1`,
      [id, status, statusCode, error],
    );
  }
}
