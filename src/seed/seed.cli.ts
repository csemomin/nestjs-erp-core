import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { seed } from './seed.js';

if (process.env.NODE_ENV === 'production') {
  throw new Error('Refusing to load demo users with a public password in production');
}
const ownerUrl = process.env.DATABASE_OWNER_URL;
if (!ownerUrl) throw new Error('DATABASE_OWNER_URL is required');

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
try {
  const created = await seed(app, ownerUrl);
  console.log(created.length > 0 ? `Seeded: ${created.join(', ')}` : 'Demo data is already there');
} finally {
  await app.close();
}
