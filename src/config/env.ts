export interface Env {
  nodeEnv: string;
  port: number;
  /** Connection used by the API. A plain role that row level security applies to. */
  databaseUrl: string;
  databasePoolSize: number;
  redisUrl: string;
  jwtSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  /** Refuses every change except signing in and out. Meant for a public demo. */
  readOnly: boolean;
  /** Webhook receivers on our own network. They may be internal and use plain HTTP. */
  webhookTrustedHosts: string[];
}

/** Shipped in docker-compose.yml so the demo starts with no setup. Refused in production. */
export const DEV_JWT_SECRET = 'dev-only-secret-change-me-dev-only-secret';

/** "a, b" becomes ['a', 'b']. */
export const hostList = (value = '') =>
  value
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean);

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const problems: string[] = [];

  const required = (name: string): string => {
    const value = source[name];
    if (!value) problems.push(`${name} is required`);
    return value ?? '';
  };
  const integer = (name: string, fallback: number): number => {
    const raw = source[name];
    if (raw === undefined || raw === '') return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value <= 0) problems.push(`${name} must be a positive integer`);
    return value;
  };
  // A typo must not leave a public demo writable, so anything but the two words is an error.
  const flag = (name: string): boolean => {
    const raw = source[name];
    if (raw === undefined || raw === '' || raw === 'false') return false;
    if (raw !== 'true') problems.push(`${name} must be true or false`);
    return true;
  };

  const env: Env = {
    nodeEnv: source.NODE_ENV ?? 'development',
    port: integer('PORT', 3000),
    databaseUrl: required('DATABASE_URL'),
    databasePoolSize: integer('DATABASE_POOL_SIZE', 20),
    redisUrl: required('REDIS_URL'),
    jwtSecret: required('JWT_SECRET'),
    accessTokenTtlSeconds: integer('ACCESS_TOKEN_TTL_SECONDS', 15 * 60),
    refreshTokenTtlSeconds: integer('REFRESH_TOKEN_TTL_SECONDS', 7 * 24 * 60 * 60),
    readOnly: flag('READ_ONLY'),
    webhookTrustedHosts: hostList(source.WEBHOOK_TRUSTED_HOSTS),
  };

  if (env.jwtSecret && env.jwtSecret.length < 32) {
    problems.push('JWT_SECRET must be at least 32 characters');
  }
  if (env.nodeEnv === 'production' && env.jwtSecret === DEV_JWT_SECRET) {
    problems.push('JWT_SECRET is the development default; set your own in production');
  }
  if (problems.length > 0) {
    throw new Error(`Invalid configuration:\n- ${problems.join('\n- ')}`);
  }
  return env;
}
