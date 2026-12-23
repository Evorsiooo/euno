/** Which host names a server must not be told to call (ADR 0004, SSRF). */

/** Private, loopback, link-local, shared and multicast IPv4 ranges, as [first number, second from, second to]. */
const PRIVATE_IPV4: readonly (readonly [number, number, number])[] = [
  [0, 0, 255], [10, 0, 255], [100, 64, 127], [127, 0, 255], [169, 254, 254], [172, 16, 31], [192, 168, 168], [198, 18, 19],
];

function privateIpv4(host: string): boolean {
  const [a = 0, b = 0] = host.split(".").map(Number);
  return a >= 224 || PRIVATE_IPV4.some(([first, from, to]) => a === first && b >= from && b <= to);
}

/** A host name that points at this machine or a private network. Only what the address itself says: names are not looked up. */
export function privateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  // An IPv6 address is accepted only from the public range, 2000::/3.
  if (host.startsWith("[")) return !/^\[[23][0-9a-f]{3}:/.test(host);
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return privateIpv4(host);
  return !host.includes(".") || /\.(localhost|local|internal|home\.arpa)$/.test(host);
}
