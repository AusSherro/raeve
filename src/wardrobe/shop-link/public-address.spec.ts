import type { networkInterfaces } from 'node:os';
import { isPublicAddress } from './public-address';

const home = {
  wifi: [
    { address: '203.8.8.20', family: 'IPv4', cidr: '203.8.8.20/24' },
    { address: '2404:6800:1:2::5', family: 'IPv6', cidr: null },
  ],
} as unknown as ReturnType<typeof networkInterfaces>;

describe('isPublicAddress', () => {
  it.each(['104.16.1.1', '23.227.38.65', '172.32.0.1', '2606:4700::6810:1'])(
    'allows %s',
    (address) => expect(isPublicAddress(address, {})).toBe(true),
  );

  it.each([
    '0.0.0.0',
    '127.0.0.1',
    '127.8.9.1',
    '10.0.0.5',
    '100.100.1.1',
    '169.254.169.254',
    '172.31.255.1',
    '192.168.68.122',
    '224.0.0.251',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:192.168.68.1',
    '::ffff:c0a8:4401',
    '64:ff9b::c0a8:4401',
    'fe80::1',
    'fe80::1%eth0',
    'fd00::1',
    'ff02::1',
    '2002:c0a8:4401::1',
    '2001:0:1234::1',
    'localhost',
    '',
  ])('refuses %s', (address) =>
    expect(isPublicAddress(address, {})).toBe(false),
  );

  it('refuses neighbours whose addresses look public', () => {
    expect(isPublicAddress('203.8.8.1', home)).toBe(false);
    expect(isPublicAddress('203.8.9.1', home)).toBe(true);
    expect(isPublicAddress('2404:6800:1:ff::9', home)).toBe(false);
    expect(isPublicAddress('2404:6800:2::9', home)).toBe(true);
  });
});
