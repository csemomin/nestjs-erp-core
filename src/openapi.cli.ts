import { writeFile } from 'node:fs/promises';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { buildOpenApi } from './openapi.js';

// Preview mode builds the routes without starting providers, so no database is needed.
const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  preview: true,
  logger: false,
});
configureApp(app);
await writeFile('openapi.json', `${JSON.stringify(buildOpenApi(app), null, 2)}\n`);
console.log('Wrote openapi.json');
