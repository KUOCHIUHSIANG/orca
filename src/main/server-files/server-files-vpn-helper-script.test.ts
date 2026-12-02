import { describe, expect, it } from 'vitest'
import { buildVpnConfig } from './server-files-vpn-config'
import { checkVpnConfig } from './server-files-vpn-helper-script'

const PROFILE = [
  'client',
  'dev tun',
  'proto udp',
  'remote 203.0.113.10 1194',
  'persist-key',
  'cipher AES-128-CBC',
  'remote-cert-tls server',
  '<ca>',
  '-----BEGIN CERTIFICATE-----',
  'MIIBszCCAVmgAwIBAgIUQ2xpZW50Q2VydGlmaWNhdGVBdXRob3JpdHkwCgYIKoZI',
  '-----END CERTIFICATE-----',
  '</ca>',
  '<key>',
  'plugin /tmp/inside-a-block-is-only-data',
  '</key>',
  ''
].join('\n')

// The helper runs this check as root, so it is the only thing between the profile and root.
describe.skipIf(process.platform === 'win32')('VPN helper config check', () => {
  it('runs what Orca builds and refuses anything that reaches past plain OpenVPN options', async () => {
    for (const blockIpv6 of [true, false]) {
      const options = { blockIpv6 }
      expect(
        await checkVpnConfig(buildVpnConfig(PROFILE, 'split', ['198.51.100.7'], options))
      ).toBeNull()
      expect(await checkVpnConfig(buildVpnConfig(PROFILE, 'full', [], options))).toBeNull()
    }

    const smuggled = [
      'plugin /tmp/x.so',
      'up /tmp/x.sh',
      '"plugin" /tmp/x.so',
      'ca /etc/master.passwd',
      'dev ../../etc/sudoers',
      'setenv opt plugin /tmp/x.so',
      // OpenVPN would read the tail past 255 bytes as its own line.
      `remote ${'a'.repeat(250)}plugin /tmp/x.so`,
      // OpenVPN closes a block at the first line that starts with its end tag, after any spaces.
      '<ca>\n</ca>junk\nplugin /tmp/x.so\n</ca>',
      '<ca>\n\v</ca>\nplugin /tmp/x.so\n</ca>',
      'route 198.51.100.7\0',
      '<connection>\nremote 203.0.113.11\n</connection>',
      '<ca>\nunclosed'
    ]
    for (const tail of smuggled) {
      expect(await checkVpnConfig(`${PROFILE}${tail}\n`), tail).not.toBeNull()
    }
  })
})
