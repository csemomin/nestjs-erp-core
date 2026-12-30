import { Logger } from '@nestjs/common';
import { loadWorkerOptions } from './options.js';
import { WebhookWorker } from './webhook-worker.js';

const worker = new WebhookWorker(loadWorkerOptions());
Logger.log('Waiting for webhook deliveries', 'WebhookWorker');

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => void worker.stop());
}
