/** `split`: only the listed hosts go through the VPN; `full`: everything does, as the server asks. */
export type VpnMode = 'split' | 'full'

/** An IPv4 address or a domain, resolved to its addresses on every connect. */
export type VpnDestination = { id: string; host: string; label: string }

export type VpnSettings = {
  mode: VpnMode
  /** Saved servers (伺服器 page) whose host goes through the VPN. */
  serverIds: string[]
  destinations: VpnDestination[]
  /** IPv6 is refused while connected, so dual-stack hosts are reached over IPv4 through the VPN. */
  blockIpv6: boolean
}

/** Shown without decrypting the stored profile. */
export type VpnProfileInfo = { remote: string; importedAt: number }

export type VpnRouteEntry = {
  /** The server's or the destination's id. */
  id: string
  source: 'server' | 'destination'
  label: string
  host: string
  ips: string[]
  /** Why `ips` is empty: the name did not resolve, it only has IPv6, or ssh names no host. */
  problem: 'unresolved' | 'ipv6-only' | 'no-host' | null
  /** The name also has IPv6 addresses, which the IPv4-only VPN cannot carry. */
  ipv6: boolean
}

export type VpnPhase = 'disconnected' | 'starting' | 'connecting' | 'connected' | 'reconnecting'

export type VpnStatus = {
  phase: VpnPhase
  tunnelIp: string | null
  /** Recent OpenVPN log lines, oldest first, for a connection that fails or hangs. */
  log: string[]
  /** Why the last connection ended without being asked to. */
  error: string | null
}

export type VpnState = {
  /** macOS only for now: Linux and Windows need their own root and driver handling. */
  platformSupported: boolean
  openvpnPath: string | null
  profile: VpnProfileInfo | null
  settings: VpnSettings
  entries: VpnRouteEntry[]
  /** What the running tunnel was started with; null when none is running. */
  active: { mode: VpnMode; routes: string[]; blockIpv6: boolean } | null
  /** The mode, the list or a domain's addresses changed since the tunnel started. */
  stale: boolean
  status: VpnStatus
}

/** Carried in ServerFilesError.detail so the page can explain a VPN failure in its own words. */
export type VpnFailureReason =
  | 'unsupported-platform'
  | 'openvpn-missing'
  | 'profile-missing'
  | 'profile-unsupported'
  | 'cannot-encrypt'
  | 'no-routes'
  | 'start-failed'
