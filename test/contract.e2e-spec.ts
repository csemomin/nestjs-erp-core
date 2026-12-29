import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Harness } from './support/harness.js';

const PUBLIC = ['/api/v1/auth/login', '/api/v1/auth/refresh', '/api/v1/auth/logout'];

interface OpenApi {
  paths: Record<string, Record<string, { security?: unknown; parameters?: { name: string }[] }>>;
}

/** Walks the published contract, so a new endpoint is covered the day it is added. */
describe('published OpenAPI contract', () => {
  let harness: Harness;
  let operations: { method: 'get' | 'post' | 'put' | 'patch' | 'delete'; path: string }[];

  beforeAll(async () => {
    harness = await Harness.start();
    const document = JSON.parse(await readFile('openapi.json', 'utf8')) as OpenApi;
    operations = Object.entries(document.paths).flatMap(([path, methods]) =>
      Object.keys(methods).map((method) => ({ method: method as 'get', path })),
    );
  });
  afterAll(() => harness.stop());

  it('lets nobody in without a token, except to sign in', async () => {
    const secured = operations.filter(({ path }) => !PUBLIC.includes(path));
    expect(secured.length).toBeGreaterThan(10);
    for (const { method, path } of secured) {
      const url = path.replace(/\{\w+\}/g, '00000000-0000-4000-8000-000000000000');
      const response = await harness.http[method](url);
      expect(`${method} ${path} ${response.status}`).toBe(`${method} ${path} 401`);
    }
  });
});
