/**
 * Office network check: is a request coming from the office's internet
 * connection? HR lists the office's public addresses (a single address or a
 * range such as 203.0.113.0/24 or an IPv6 /64). A scan from elsewhere is still
 * saved, but flagged for HR (the owner chose flag, not block).
 */

import { BlockList, isIP } from "node:net";

/** Narrowest range HR may enter: wider would let a whole provider in. */
const MIN_PREFIX = { 4: 16, 6: 48 } as const;

/** The cleaned entry, or null when it is not an address or a sensible range. */
export function parseOfficeNetwork(entry: string): string | null {
  const value = entry.trim();
  const [address = "", prefixText, extra] = value.split("/");
  if (extra !== undefined) return null;
  const family = isIP(address);
  if (family !== 4 && family !== 6) return null;
  if (prefixText === undefined) return value;
  if (!/^\d{1,3}$/.test(prefixText)) return null;
  const prefix = Number(prefixText);
  const max = family === 4 ? 32 : 128;
  if (prefix > max || prefix < MIN_PREFIX[family]) return null;
  return `${address}/${prefix}`;
}

/** An IPv4 address written as IPv6 (::ffff:1.2.3.4), as some proxies report it. */
function unmapped(ip: string): string {
  const match = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  return match?.[1] ?? ip;
}

/**
 * Whether `ip` is on one of `networks`. Null when unknown: no network is set
 * (the check is off) or the address is missing or not an address.
 */
export function isOnOfficeNetwork(ip: string | undefined, networks: readonly string[]): boolean | null {
  if (networks.length === 0 || !ip) return null;
  const address = unmapped(ip.trim());
  const family = isIP(address);
  if (family !== 4 && family !== 6) return null;

  const list = new BlockList();
  for (const entry of networks) {
    const parsed = parseOfficeNetwork(entry);
    if (!parsed) continue;
    const [net = "", prefix] = parsed.split("/");
    const type = isIP(net) === 4 ? "ipv4" : "ipv6";
    if (prefix === undefined) list.addAddress(net, type);
    else list.addSubnet(net, Number(prefix), type);
  }
  return list.check(address, family === 4 ? "ipv4" : "ipv6");
}
