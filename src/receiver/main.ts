import { asWebhookSecret } from '../webhooks/signature.js';
import { createReceiver } from './receiver.js';

const rawSecret = process.env.WEBHOOK_SECRET;
if (!rawSecret) throw new Error('WEBHOOK_SECRET is required');
const secret = asWebhookSecret(rawSecret);

const server = createReceiver(secret, ({ id, type, data }) => {
  console.log(`Signature ok: ${type} ${id} ${JSON.stringify(data)}`);
});
server.listen(4000, () => console.log('Waiting for webhooks on port 4000'));

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => server.close());
}
