import { describe, expect, it } from 'vitest'
import { buildVpnConfig } from './server-files-vpn-config'

const PROFILE = [
  'client',
  'dev tun',
  'remote 203.0.113.10 1194',
  'route 10.0.0.0 255.0.0.0',
  'redirect-gateway def1',
  'pull-filter accept "route"',
  ''
].join('\n')

function routingLines(config: string): string[] {
  return config.split('\n').filter((line) => /^(route|redirect-gateway|pull-filter)\b/.test(line))
}

// OpenVPN deletes a pushed route even when adding it failed, so a pushed default route that
// collided with the Mac's own would take the Mac's default route down on disconnect.
describe('buildVpnConfig', () => {
  it('decides every route itself and never takes the server’s or the profile’s', () => {
    const off = { blockIpv6: false }
    expect(routingLines(buildVpnConfig(PROFILE, 'split', ['198.51.100.7'], off))).toEqual([
      'route-nopull',
      'route 198.51.100.7 255.255.255.255'
    ])
    expect(routingLines(buildVpnConfig(PROFILE, 'full', [], off))).toEqual([
      'route-nopull',
      'redirect-gateway def1'
    ])
  })

  // Blocking IPv6 diverts only IPv6; split mode must never also send all IPv4 into the tunnel.
  it('blocks IPv6 without turning split mode into a full tunnel', () => {
    const on = { blockIpv6: true }
    expect(routingLines(buildVpnConfig(PROFILE, 'split', ['198.51.100.7'], on))).toEqual([
      'route-nopull',
      'route 198.51.100.7 255.255.255.255',
      'redirect-gateway ipv6 !ipv4'
    ])
    expect(routingLines(buildVpnConfig(PROFILE, 'full', [], on))).toEqual([
      'route-nopull',
      'redirect-gateway def1 ipv6'
    ])
  })
})
