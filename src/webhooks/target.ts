import { lookup } from 'node:dns/promises';
import { BlockList, isIPv6 } from 'node:net';

/** Addresses that lead into our own network, to the cloud's metadata service or nowhere. */
const INTERNAL = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const) {
  INTERNAL.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  ['::', 96],
  ['64:ff9b::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const) {
  INTERNAL.addSubnet(network, prefix, 'ipv6');
}

/** Also recognizes IPv4 addresses written as IPv6, such as ::ffff:127.0.0.1. */
export const isInternal = (address: string) =>
  INTERNAL.check(address, isIPv6(address) ? 'ipv6' : 'ipv4');

export interface Target {
  url: URL;
  /** Connect to this address, not to the name: the name could point elsewhere a moment later. */
  address: string;
}

/**
 * A tenant chooses the URL, but our server makes the request. Without this check, a tenant could
 * use us to reach machines that only we can reach. It runs when an endpoint is saved, to give a
 * clear error, and again before every delivery, because DNS can change in between.
 *
 * `trustedHosts` skip the check. They are for receivers on our own network, such as the demo one.
 */
export async function resolveTarget(raw: string, trustedHosts: string[]): Promise<Target> {
  const url = URL.parse(raw);
  if (!url || !['http:', 'https:'].includes(url.protocol)) throw new Error('This is not a web URL');
  if (url.username || url.password) throw new Error('The URL must not contain a password');

  const host = url.hostname.replace(/^\[|\]$/g, '');
  const trusted = trustedHosts.includes(host);
  if (!trusted && url.protocol !== 'https:') throw new Error('The URL must start with https://');

  const addresses = await lookup(host, { all: true }).catch(() => []);
  const [first] = addresses;
  if (!first) throw new Error(`The host ${host} cannot be found`);
  if (!trusted && addresses.some(({ address }) => isInternal(address))) {
    throw new Error(`The host ${host} is not on the public internet`);
  }
  return { url, address: first.address };
}
