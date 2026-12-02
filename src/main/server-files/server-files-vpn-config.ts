import { isIPv4 } from 'node:net'
import type { VpnMode } from '../../shared/server-files-vpn-types'

// Orca decides routing itself; `setenv` and `block-outside-dns` only matter to other clients.
const MANAGED_OPTIONS = new Set([
  'route',
  'route-nopull',
  'redirect-gateway',
  'pull-filter',
  'setenv',
  'setenv-safe',
  'block-outside-dns',
  'ifconfig-ipv6',
  'block-ipv6'
])

// OpenVPN's own recipe for an IPv4-only server: IPv6 is sent into the tunnel, where block-ipv6
// answers "no route" at once, so dual-stack apps fall straight back to IPv4 (and so to the VPN).
// The address is a private one that only this Mac's end of the tunnel uses.
const BLOCK_IPV6 = ['ifconfig-ipv6 fd15:53b6:dead::2/64 fd15:53b6:dead::1', 'block-ipv6']

type ProfileLine = { text: string; option: string | null }

/** Each line with its option name, or null inside an inline block (<ca> … </ca>) and comments. */
function profileLines(profile: string): ProfileLine[] {
  let block: string | null = null
  return profile
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((text) => {
      const trimmed = text.trim()
      if (block) {
        if (trimmed.startsWith(`</${block}>`)) {
          block = null
        }
        return { text, option: null }
      }
      const tag = /^<([a-z0-9-]+)>$/.exec(trimmed)
      if (tag) {
        block = tag[1]
        return { text, option: null }
      }
      if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith(';')) {
        return { text, option: null }
      }
      return { text, option: trimmed.split(/\s+/)[0] }
    })
}

/** `host:port` of the first `remote`, or null when the file is not a client profile. */
export function vpnProfileRemote(profile: string): string | null {
  for (const line of profileLines(profile)) {
    if (line.option === 'remote') {
      const [, host, port] = line.text.trim().split(/\s+/)
      return host ? `${host}${port ? `:${port}` : ''}` : null
    }
  }
  return null
}

/**
 * The profile with its own routing lines replaced by Orca's. Pushed routes are always refused:
 * a pushed `route 0.0.0.0 0.0.0.0` (or the office LAN) fails to add over an existing route, yet
 * OpenVPN still deletes it on disconnect, taking the Mac's real default route (or LAN) with it.
 */
export function buildVpnConfig(
  profile: string,
  mode: VpnMode,
  routes: string[],
  options: { blockIpv6: boolean }
): string {
  const invalid = routes.find((ip) => !isIPv4(ip))
  if (invalid) {
    throw new Error(`Not an IPv4 address: ${invalid}`)
  }
  const kept = profileLines(profile)
    .filter((line) => line.option === null || !MANAGED_OPTIONS.has(line.option))
    .map((line) => line.text)
  const { blockIpv6 } = options
  const routing =
    mode === 'split'
      ? [
          ...routes.map((ip) => `route ${ip} 255.255.255.255`),
          ...(blockIpv6 ? ['redirect-gateway ipv6 !ipv4'] : [])
        ]
      : [blockIpv6 ? 'redirect-gateway def1 ipv6' : 'redirect-gateway def1']
  return [
    ...kept,
    '# Orca',
    // Also drops pushed DNS; route-gateway still comes from the server.
    'route-nopull',
    ...routing,
    ...(blockIpv6 ? BLOCK_IPV6 : []),
    // A dropped network comes back within seconds, not after OpenVPN's 5-minute backoff.
    'connect-retry 1 10',
    ''
  ].join('\n')
}
