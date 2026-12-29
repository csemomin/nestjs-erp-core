import { HttpStatus } from '@nestjs/common';

/**
 * A business rule said no. Services throw this; the filter turns it into an RFC 9457 problem
 * document. `code` is part of the API contract, so clients can branch on it without parsing text.
 */
export class Problem extends Error {
  constructor(
    readonly status: HttpStatus,
    readonly code: string,
    detail: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(detail);
  }

  static badRequest(code: string, detail: string, extra?: Record<string, unknown>) {
    return new Problem(HttpStatus.BAD_REQUEST, code, detail, extra);
  }
  static unauthorized(code: string, detail: string) {
    return new Problem(HttpStatus.UNAUTHORIZED, code, detail);
  }
  static forbidden(code: string, detail: string, extra?: Record<string, unknown>) {
    return new Problem(HttpStatus.FORBIDDEN, code, detail, extra);
  }
  static notFound(entity: string, id: string) {
    return new Problem(HttpStatus.NOT_FOUND, 'NOT_FOUND', `${entity} ${id} was not found`);
  }
  /** The request is valid but clashes with the current state of the data. */
  static conflict(code: string, detail: string, extra?: Record<string, unknown>) {
    return new Problem(HttpStatus.CONFLICT, code, detail, extra);
  }
  /** The request is well formed but breaks a business rule whatever the current state is. */
  static unprocessable(code: string, detail: string, extra?: Record<string, unknown>) {
    return new Problem(HttpStatus.UNPROCESSABLE_ENTITY, code, detail, extra);
  }
}
