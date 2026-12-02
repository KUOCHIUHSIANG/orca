import { lookup, resolve6 } from 'node:dns/promises'
import { isIP, isIPv4 } from 'node:net'
import type { ServerProfile } from '../../shared/server-files-types'
import type { VpnRouteEntry, VpnSettings } from '../../shared/server-files-vpn-types'
import { runSshG } from '../ssh/config/ssh-g-config-resolution'

type Addresses = Pick<VpnRouteEntry, 'ips' | 'problem' | 'ipv6'>

/** Every IPv4 address the system resolver gives, so a load-balanced name is fully covered. */
async function ipv4Addresses(host: string): Promise<string[]> {
  try {
    const found = await lookup(host, { family: 4, all: true })
    return [...new Set(found.map((entry) => entry.address))].sort()
  } catch {
    return []
  }
}

// Asks DNS directly, so the answer does not depend on whether this network has IPv6.
async function hasIpv6(host: string): Promise<boolean> {
  try {
    return (await resolve6(host)).length > 0
  } catch {
    return false
  }
}

async function addressesOf(host: string): Promise<Addresses> {
  if (isIPv4(host)) {
    return { ips: [host], problem: null, ipv6: false }
  }
  if (isIP(host) === 6) {
    return { ips: [], problem: 'ipv6-only', ipv6: true }
  }
  const [ips, ipv6] = await Promise.all([ipv4Addresses(host), hasIpv6(host)])
  if (ips.length === 0) {
    return { ips, problem: ipv6 ? 'ipv6-only' : 'unresolved', ipv6 }
  }
  return { ips, problem: null, ipv6 }
}

async function serverHost(profile: ServerProfile): Promise<string | null> {
  if (profile.endpoint.kind === 'manual') {
    return profile.endpoint.host
  }
  // Plain `ssh -G`: resolveWithSshG's HOME-divergence check reads the disk synchronously.
  return (await runSshG(['-G', '--', profile.endpoint.alias]))?.hostname ?? null
}

export async function resolveVpnEntries(
  settings: VpnSettings,
  profiles: ServerProfile[]
): Promise<VpnRouteEntry[]> {
  const servers = profiles.filter((profile) => settings.serverIds.includes(profile.id))
  const serverEntries = servers.map(async (profile): Promise<VpnRouteEntry> => {
    const host = await serverHost(profile)
    const fallbackHost = profile.endpoint.kind === 'manual' ? '' : profile.endpoint.alias
    return {
      id: profile.id,
      source: 'server',
      label: profile.label,
      host: host ?? fallbackHost,
      ...(host ? await addressesOf(host) : { ips: [], problem: 'no-host', ipv6: false })
    }
  })
  const destinationEntries = settings.destinations.map(
    async (destination): Promise<VpnRouteEntry> => ({
      id: destination.id,
      source: 'destination',
      label: destination.label,
      host: destination.host,
      ...(await addressesOf(destination.host))
    })
  )
  return Promise.all([...serverEntries, ...destinationEntries])
}

export function vpnRoutes(entries: VpnRouteEntry[]): string[] {
  return [...new Set(entries.flatMap((entry) => entry.ips))].sort()
}
