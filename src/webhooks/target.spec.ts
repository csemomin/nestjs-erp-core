import { describe, expect, it } from 'vitest';
import { isInternal, resolveTarget } from './target.js';

describe('webhook target', () => {
  it.each([
    'http://203.0.113.9/', // public, but not encrypted
    'https://127.0.0.1/',
    'https://2130706433/', // 127.0.0.1 written as one number
    'https://0x7f.1/', // and as hexadecimal
    'https://localhost/',
    'https://10.1.2.3/',
    'https://172.31.0.1/',
    'https://192.168.1.1/',
    'https://169.254.169.254/latest/meta-data/', // cloud credentials
    'https://[::1]/',
    'https://[::ffff:10.0.0.1]/',
    'https://[fd00::1]/',
    'https://user:password@203.0.113.9/',
    'https://no-such-host.invalid/',
    'file:///etc/passwd',
    'not a url',
  ])('refuses %s', async (url) => {
    await expect(resolveTarget(url, [])).rejects.toThrow();
  });

  it('accepts a public address and connects to exactly that address', async () => {
    const target = await resolveTarget('https://203.0.113.9:8443/hook?a=1', []);
    expect(target.address).toBe('203.0.113.9');
  });

  it('lets a trusted host be internal and use plain HTTP, but no other host', async () => {
    const target = await resolveTarget('http://localhost:4000/', ['localhost']);
    expect(isInternal(target.address)).toBe(true);
    await expect(resolveTarget('http://127.0.0.1:4000/', ['localhost'])).rejects.toThrow();
  });

  it.each(['1.1.1.1', '172.32.0.1', '2606:4700:4700::1111'])('knows that %s is public', (ip) => {
    expect(isInternal(ip)).toBe(false);
  });
});
