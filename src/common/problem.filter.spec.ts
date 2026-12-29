import { BadRequestException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { toProblem } from './problem.filter.js';
import { Problem } from './problem.js';

const databaseError = (code: string) =>
  new QueryFailedError('SELECT 1', [], Object.assign(new Error('secret detail'), { code }));

describe('toProblem', () => {
  it('passes business problems through', () => {
    const problem = Problem.conflict('INSUFFICIENT_STOCK', 'Only 3 left', { available: 3 });
    expect(toProblem(problem)).toBe(problem);
  });

  it('collects validation messages', () => {
    const problem = toProblem(new BadRequestException(['sku must be a string']));
    expect(problem).toMatchObject({
      status: 400,
      code: 'VALIDATION_FAILED',
      extra: { errors: ['sku must be a string'] },
    });
  });

  it('maps unique violations and lock failures to answers a client can act on', () => {
    expect(toProblem(databaseError('23505'))).toMatchObject({ status: 409, code: 'DUPLICATE' });
    expect(toProblem(databaseError('55P03'))).toMatchObject({ status: 503, code: 'BUSY' });
  });

  it('never leaks internals from unexpected errors', () => {
    expect(toProblem(databaseError('42703')).message).not.toContain('secret');
    expect(toProblem(new Error('secret')).message).not.toContain('secret');
  });
});
