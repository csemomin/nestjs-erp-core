import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { QueryFailedError } from 'typeorm';
import { Problem } from './problem.js';

export interface ProblemBody {
  type: string;
  title: string;
  status: number;
  code: string;
  detail: string;
  requestId?: string;
  [extra: string]: unknown;
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger('Http');

  catch(exception: unknown, host: ArgumentsHost): void {
    const request = host.switchToHttp().getRequest<Request>();
    const response = host.switchToHttp().getResponse<Response>();
    const problem = toProblem(exception);

    if (problem.status >= 500) {
      const stack = exception instanceof Error ? exception.stack : String(exception);
      this.logger.error({ requestId: request.requestId, path: request.path, stack });
    }
    const body: ProblemBody = {
      ...problem.extra,
      type: 'about:blank',
      title: titleOf(problem.status),
      status: problem.status,
      code: problem.code,
      detail: problem.message,
      requestId: request.requestId,
    };
    response.status(problem.status).type('application/problem+json').send(JSON.stringify(body));
  }
}

export function toProblem(exception: unknown): Problem {
  if (exception instanceof Problem) return exception;
  if (exception instanceof HttpException) return fromHttpException(exception);
  if (exception instanceof QueryFailedError) return fromDatabase(exception);
  return internalError();
}

function fromHttpException(exception: HttpException): Problem {
  const status = exception.getStatus();
  const payload = exception.getResponse();
  const message =
    typeof payload === 'object' ? (payload as { message?: unknown }).message : payload;
  // class-validator failures reach us as an array of messages.
  if (Array.isArray(message)) {
    return new Problem(status, 'VALIDATION_FAILED', 'The request is not valid', {
      errors: message,
    });
  }
  const code = titleOf(status).toUpperCase().replaceAll(' ', '_');
  return new Problem(status, code, exception.message);
}

/** Only errors a caller can act on are translated. Everything else stays a logged 500. */
function fromDatabase(exception: QueryFailedError): Problem {
  const { code, constraint } = exception.driverError as { code?: string; constraint?: string };
  switch (code) {
    case '23505':
      return Problem.conflict('DUPLICATE', 'A record with the same unique value already exists', {
        constraint,
      });
    case '23502': // not_null_violation: an optional field was sent as null
    case '22021': // character_not_in_repertoire: PostgreSQL cannot store a NUL character
      return Problem.badRequest('VALIDATION_FAILED', 'The request is not valid', {
        errors: ['A field holds null or a character that cannot be stored'],
      });
    case '40P01': // deadlock_detected
    case '40001': // serialization_failure
    case '55P03': // lock_not_available
      return new Problem(
        HttpStatus.SERVICE_UNAVAILABLE,
        'BUSY',
        'The records are locked by another request. Retry with the same Idempotency-Key.',
      );
    default:
      return internalError();
  }
}

function internalError(): Problem {
  return new Problem(
    HttpStatus.INTERNAL_SERVER_ERROR,
    'INTERNAL_ERROR',
    'Something went wrong. Quote the requestId when reporting this.',
  );
}

function titleOf(status: number): string {
  const name = HttpStatus[status] ?? 'ERROR';
  const words = name.toLowerCase().replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}
