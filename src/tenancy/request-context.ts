import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { Problem } from '../common/problem.js';

/** Who is asking, for which tenant. Built once by the auth guard and passed down explicitly. */
export interface RequestContext {
  tenantId: string;
  userId: string;
  requestId: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    context?: RequestContext;
  }
}

export const Ctx = createParamDecorator((_: unknown, host: ExecutionContext): RequestContext => {
  const { context } = host.switchToHttp().getRequest<Request>();
  if (!context) throw Problem.unauthorized('UNAUTHENTICATED', 'Sign in first');
  return context;
});
