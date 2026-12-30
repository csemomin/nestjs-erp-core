import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import type { Target } from '../webhooks/target.js';

/**
 * Posts JSON to an address that was already checked and resolves to the status code. Redirects are
 * not followed, because a redirect could lead back into our own network.
 */
export function post(
  { url, address }: Target,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number,
): Promise<number> {
  const secure = url.protocol === 'https:';
  const name = url.hostname.replace(/^\[|\]$/g, '');
  return new Promise((resolve, reject) => {
    const request = (secure ? https : http).request(
      {
        method: 'POST',
        host: address,
        port: url.port || (secure ? 443 : 80),
        path: url.pathname + url.search,
        // The certificate must belong to the name in the URL, not to the address.
        servername: isIP(name) ? '' : name,
        headers: {
          ...headers,
          host: url.host,
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
        },
        agent: false,
        signal: AbortSignal.timeout(timeoutMs),
      },
      (response) => {
        resolve(response.statusCode ?? 0);
        // The answer's text does not matter, and it could be endless.
        response.destroy();
      },
    );
    request.on('error', reject);
    request.end(body);
  });
}
