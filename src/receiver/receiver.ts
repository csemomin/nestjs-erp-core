import http, { type IncomingMessage } from 'node:http';
import { text } from 'node:stream/consumers';
import { verify, type WebhookHeaders } from '../webhooks/signature.js';

export interface ReceivedEvent {
  id: string;
  type: string;
  timestamp: string;
  data: Record<string, unknown>;
}

/**
 * A small example of the other side: check the signature, handle each event id once, then answer.
 *
 * The ids are kept in memory here. A real receiver inserts the id into a table with a unique index,
 * in the same transaction as its own work, so that a restart cannot make it work twice.
 */
export function createReceiver(
  secret: string,
  handle: (event: ReceivedEvent) => void | Promise<void>,
): http.Server {
  const handled = new Set<string>();

  const statusFor = async (request: IncomingMessage): Promise<number> => {
    const body = await text(request);
    const headers = request.headers as unknown as WebhookHeaders;
    try {
      verify(secret, headers, body);
    } catch {
      return 401;
    }
    const id = headers['webhook-id'];
    if (!handled.has(id)) {
      await handle({ id, ...(JSON.parse(body) as Omit<ReceivedEvent, 'id'>) });
      handled.add(id);
    }
    // A repeat gets the same answer, or the sender would keep trying.
    return 204;
  };

  return http.createServer((request, response) => {
    statusFor(request)
      .catch(() => 500)
      .then((status) => response.writeHead(status).end())
      .catch(() => response.destroy());
  });
}
