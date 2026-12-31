import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Signs and checks webhooks the way https://www.standardwebhooks.com describes, so a receiver can
 * use an existing library instead of code written for this API.
 */
const PREFIX = 'whsec_';
export const TOLERANCE_SECONDS = 5 * 60;

/** Accepts a full Standard Webhooks secret, or only its base64 key. */
export function asWebhookSecret(value: string): string {
  return value.startsWith(PREFIX) ? value : PREFIX + value;
}

export interface WebhookHeaders {
  'webhook-id': string;
  /** Seconds since 1970, set again for every attempt. */
  'webhook-timestamp': string;
  /** One or more "v1,<base64>" signatures, separated by spaces. */
  'webhook-signature': string;
}

export const newSecret = () => PREFIX + randomBytes(32).toString('base64');

export function sign(
  secret: string,
  id: string,
  body: string,
  now: number = Date.now(),
): WebhookHeaders {
  const timestamp = String(Math.floor(now / 1000));
  return {
    'webhook-id': id,
    'webhook-timestamp': timestamp,
    'webhook-signature': `v1,${hmac(secret, id, timestamp, body)}`,
  };
}

/** Throws unless the message is unchanged, from someone who knows the secret, and recent. */
export function verify(
  secret: string,
  headers: WebhookHeaders,
  body: string,
  now: number = Date.now(),
): void {
  const { 'webhook-id': id, 'webhook-timestamp': timestamp } = headers;
  const expected = Buffer.from(`v1,${hmac(secret, id, timestamp, body)}`);
  const valid = headers['webhook-signature'].split(' ').some((candidate) => {
    const given = Buffer.from(candidate);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!valid) throw new Error('The signature does not match');
  // Checked after the signature: only then is the timestamp known to be ours. A copy of an old
  // request keeps its old timestamp, and changing that breaks the signature.
  if (Math.abs(now / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) {
    throw new Error('The timestamp is too old or in the future');
  }
}

function hmac(secret: string, id: string, timestamp: string, body: string): string {
  const key = Buffer.from(secret.slice(PREFIX.length), 'base64');
  return createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');
}
