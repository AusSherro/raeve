import { BlockList, isIP, isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';

/** IPv4 ranges that never belong to a public website. */
const NOT_PUBLIC_V4: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

/** Public IPv6 addresses are all in 2000::/3, apart from these. */
const NOT_PUBLIC_V6: [string, number][] = [
  // Teredo and 6to4 can carry a private IPv4 address inside.
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
];

/**
 * Devices at home often have public IPv6 addresses, which share their first
 * bits with this computer's. Providers hand a home a /48 at most.
 */
const HOME_PREFIX_V6 = 48;

const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');

const notPublic = new BlockList();
for (const [net, prefix] of NOT_PUBLIC_V4) {
  notPublic.addSubnet(net, prefix, 'ipv4');
}
for (const [net, prefix] of NOT_PUBLIC_V6) {
  notPublic.addSubnet(net, prefix, 'ipv6');
}

type Interfaces = ReturnType<typeof networkInterfaces>;

/** The networks this computer is on, whatever their addresses look like. */
function ownNetworks(interfaces: Interfaces): BlockList {
  const own = new BlockList();
  for (const { address, family, cidr } of Object.values(interfaces).flatMap(
    (addresses) => addresses ?? [],
  )) {
    if (family === 'IPv4') {
      const prefix = Number(cidr?.split('/')[1] ?? 32);
      own.addSubnet(address, prefix, 'ipv4');
    } else if (publicV6.check(address, 'ipv6')) {
      own.addSubnet(address, HOME_PREFIX_V6, 'ipv6');
    }
  }
  return own;
}

/**
 * Whether an IP address is out on the internet, rather than this computer or
 * something on its network.
 */
export function isPublicAddress(
  address: string,
  interfaces: Interfaces = networkInterfaces(),
): boolean {
  if (!isIP(address)) return false;
  const family = isIPv4(address) ? 'ipv4' : 'ipv6';
  // This also leaves out IPv4 addresses written as IPv6 ones.
  if (family === 'ipv6' && !publicV6.check(address, family)) return false;
  return (
    !notPublic.check(address, family) &&
    !ownNetworks(interfaces).check(address, family)
  );
}
