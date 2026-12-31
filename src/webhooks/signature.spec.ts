import { describe, expect, it } from 'vitest';
import { asWebhookSecret, newSecret, sign, verify } from './signature.js';

const secret = newSecret();
const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const body = '{"type":"stock.adjusted"}';

describe('webhook signature', () => {
  it('adds the prefix when compose stores only the key', () => {
    expect(asWebhookSecret('ZGV2LW9ubHktd2ViaG9vay1zZWNyZXQtY2hhbmdlLW1l')).toBe(
      'whsec_' + 'ZGV2LW9ubHktd2ViaG9vay1zZWNyZXQtY2hhbmdlLW1l',
    );
  });

  it('equals what the Standard Webhooks library computes', () => {
    const headers = sign(
      'whsec_' + 'MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
      'msg_p5jXN8AQM9LWM0D4loKWxJek',
      '{"test": 2432232314}',
      1_614_265_330_000,
    );
    expect(headers['webhook-signature']).toBe('v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=');
  });

  it('accepts an unchanged, recent message', () => {
    const headers = sign(secret, 'event-1', body, NOW);
    expect(() => verify(secret, headers, body, NOW + 4 * MINUTE)).not.toThrow();
  });

  it('accepts one valid signature among several', () => {
    const headers = sign(secret, 'event-1', body, NOW);
    const both = { ...headers, 'webhook-signature': `v1,other ${headers['webhook-signature']}` };
    expect(() => verify(secret, both, body, NOW)).not.toThrow();
  });

  it('rejects a changed body, id or timestamp, and another secret', () => {
    const headers = sign(secret, 'event-1', body, NOW);
    const later = String(NOW / 1000 + 60);
    const bad = /signature does not match/;
    expect(() => verify(secret, headers, `${body} `, NOW)).toThrow(bad);
    expect(() => verify(secret, { ...headers, 'webhook-id': 'event-2' }, body, NOW)).toThrow(bad);
    expect(() => verify(secret, { ...headers, 'webhook-timestamp': later }, body, NOW)).toThrow(
      bad,
    );
    expect(() => verify(newSecret(), headers, body, NOW)).toThrow(bad);
  });

  it('rejects a valid message that is replayed later', () => {
    const headers = sign(secret, 'event-1', body, NOW);
    expect(() => verify(secret, headers, body, NOW + 6 * MINUTE)).toThrow(/too old/);
  });
});
