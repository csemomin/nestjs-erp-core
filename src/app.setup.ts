import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { ProblemFilter } from './common/problem.filter.js';
import { requestId } from './common/request-id.js';

/** Everything main.ts and the e2e tests must share, so tests exercise the real pipeline. */
export function configureApp(app: NestExpressApplication): void {
  app.use(requestId);
  app.use(helmet());
  app.setGlobalPrefix('api/v1', { exclude: ['health/live', 'health/ready'] });
  app.useGlobalFilters(new ProblemFilter());
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.enableShutdownHooks();
}
