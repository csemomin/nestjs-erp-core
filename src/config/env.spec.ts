import { describe, expect, it } from 'vitest';
import { DEV_JWT_SECRET, loadEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgres://app@localhost/erp',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'x'.repeat(40),
};

describe('loadEnv', () => {
  it('applies defaults', () => {
    expect(loadEnv(valid)).toMatchObject({ port: 3000, databasePoolSize: 20, readOnly: false });
  });

  it('reports every problem at once', () => {
    expect(() => loadEnv({ PORT: 'abc' })).toThrow(/PORT[\s\S]*DATABASE_URL[\s\S]*REDIS_URL/);
  });

  it('takes only true or false for READ_ONLY', () => {
    expect(loadEnv({ ...valid, READ_ONLY: 'true' }).readOnly).toBe(true);
    expect(loadEnv({ ...valid, READ_ONLY: 'false' }).readOnly).toBe(false);
    expect(() => loadEnv({ ...valid, READ_ONLY: 'yes' })).toThrow(/READ_ONLY/);
  });

  it('refuses the development JWT secret in production', () => {
    const source = { ...valid, JWT_SECRET: DEV_JWT_SECRET };
    expect(() => loadEnv({ ...source, NODE_ENV: 'production' })).toThrow(/development default/);
    expect(() => loadEnv({ ...source, NODE_ENV: 'development' })).not.toThrow();
  });
});
