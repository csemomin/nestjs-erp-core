import { applyDecorators, createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Problem } from '../common/problem.js';

export const REPLAYED_HEADER = 'Idempotent-Replayed';

export interface IdempotencyHandle {
  key: string;
  /** Tells the client that this answer was stored by an earlier, identical request. */
  markReplayed(): void;
}

/** Documents the required header. Pair it with an @Idempotency() parameter. */
export const Idempotent = () =>
  applyDecorators(
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      description:
        'Unique per intended action, for example a UUID. Repeating a request with the same key ' +
        'returns the first answer and changes nothing.',
      schema: { type: 'string', minLength: 8, maxLength: 100 },
    }),
  );

export const Idempotency = createParamDecorator(
  (_: unknown, host: ExecutionContext): IdempotencyHandle => {
    const key = host.switchToHttp().getRequest<Request>().get('idempotency-key');
    if (!key || !/^[\w-]{8,100}$/.test(key)) {
      throw Problem.badRequest(
        'IDEMPOTENCY_KEY_REQUIRED',
        'Send an Idempotency-Key header of 8 to 100 letters, digits, "-" or "_"',
      );
    }
    const response = host.switchToHttp().getResponse<Response>();
    return { key, markReplayed: () => response.setHeader(REPLAYED_HEADER, 'true') };
  },
);
