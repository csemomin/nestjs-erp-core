import { hostList } from '../config/env.js';

export interface WorkerOptions {
  /** Connection as erp_worker, which sees the webhook tables of all tenants and nothing else. */
  databaseUrl: string;
  redisUrl: string;
  trustedHosts: string[];
  /** How often to look for new deliveries. */
  pollMs: number;
  /** A receiver that has not answered by then counts as failed. */
  timeoutMs: number;
  /** After this many failed attempts the delivery is dead. */
  attempts: number;
  /** Wait before the second attempt. It doubles after each further failure. */
  retryDelayMs: number;
}

/** Ten attempts with waits that double from 10 seconds: 40 to 90 minutes in all. */
export function loadWorkerOptions(source: NodeJS.ProcessEnv = process.env): WorkerOptions {
  const { DATABASE_URL: databaseUrl, REDIS_URL: redisUrl } = source;
  if (!databaseUrl || !redisUrl) throw new Error('DATABASE_URL and REDIS_URL are required');
  return {
    databaseUrl,
    redisUrl,
    trustedHosts: hostList(source.WEBHOOK_TRUSTED_HOSTS),
    pollMs: 1_000,
    timeoutMs: 10_000,
    attempts: 10,
    retryDelayMs: 10_000,
  };
}
