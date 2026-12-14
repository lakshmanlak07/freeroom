/**
 * fetch() for URLs a Campus Admin typed in (SSRF guard). The host name is resolved by OUR lookup
 * on every connection and the socket connects to exactly the address that was checked, so a name
 * that resolves (or re-resolves) to loopback, private, link-local, CGNAT or other non-public
 * space is refused. Redirects are never followed. https only.
 */
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

const NON_PUBLIC = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // CGNAT
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local, cloud metadata
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3], // multicast + reserved
] as const) {
  NON_PUBLIC.addSubnet(net, prefix, 'ipv4');
}
for (const [net, prefix] of [
  ['::', 127], // unspecified + loopback
  ['64:ff9b::', 96], // NAT64
  ['2002::', 16], // 6to4
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['ff00::', 8], // multicast
] as const) {
  NON_PUBLIC.addSubnet(net, prefix, 'ipv6');
}

/** True only for a literal IP in public space. IPv4-mapped IPv6 is checked as IPv4. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (!family) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return isPublicAddress(mapped[1]!);
  return !NON_PUBLIC.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

/** dns.lookup that fails unless EVERY resolved address is public. */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    const list = addresses as LookupAddress[] | undefined;
    if (err || !list?.length) return callback(err ?? new Error('host not found'), '', 0);
    if (!list.every((a) => isPublicAddress(a.address))) {
      return callback(new Error('host resolves to a non-public address'), '', 0);
    }
    if (options.all) return callback(null, list as never, 0);
    callback(null, list[0]!.address, list[0]!.family);
  });
};

const MAX_BODY_BYTES = 5 * 1024 * 1024;
const NO_BODY = new Set([101, 204, 205, 304]);

/** Minimal fetch: GET, https, pinned public address, no redirects, body capped at 5 MB. */
export const publicFetch: typeof fetch = (input, init) =>
  new Promise<Response>((resolve, reject) => {
    const url = new URL(String(input));
    if (url.protocol !== 'https:') return reject(new Error('https only'));
    // An IP literal never reaches the lookup below, so check it here.
    const literal = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(literal) && !isPublicAddress(literal)) {
      return reject(new Error('host is a non-public address'));
    }
    const req = request(
      url,
      {
        method: 'GET',
        lookup: publicLookup,
        headers: init?.headers as Record<string, string> | undefined,
        signal: init?.signal ?? undefined,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > MAX_BODY_BYTES) return req.destroy(new Error('response too large'));
          chunks.push(c);
        });
        res.on('error', reject);
        res.on('end', () => {
          const status = res.statusCode ?? 502;
          const headers = new Headers();
          for (const [k, v] of Object.entries(res.headers)) {
            if (typeof v === 'string') headers.set(k, v);
          }
          resolve(
            new Response(NO_BODY.has(status) ? null : Buffer.concat(chunks), { status, headers }),
          );
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
