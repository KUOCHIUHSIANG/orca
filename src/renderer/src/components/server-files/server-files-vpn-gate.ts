import type { VpnPhase } from '../../../../shared/server-files-vpn-types'
import { connectServer } from './server-files-navigation'
import { profileById } from './server-files-store'
import { connectVpn, refreshVpnState, useServerVpnStore } from './server-files-vpn-store'

/** `vpn-off`: nothing is connected; `not-applied`: the running tunnel predates this server. */
export type VpnGateRequest = { serverLabel: string; reason: 'vpn-off' | 'not-applied' }

/** `vpn` starts or re-applies the VPN first; null cancels the connection. */
export type VpnGateAnswer = 'vpn' | 'direct' | null

const SETTLE_TIMEOUT_MS = 60_000

/** Resolves once the VPN is connected (true), gone (false) or still busy after the timeout. */
function vpnSettled(): Promise<boolean> {
  const phaseNow = (): VpnPhase | undefined => useServerVpnStore.getState().state?.status.phase
  return new Promise((resolve) => {
    const settle = (phase: VpnPhase | undefined): boolean => {
      if (phase === 'connected' || phase === 'disconnected' || phase === undefined) {
        unsubscribe()
        clearTimeout(timer)
        resolve(phase === 'connected')
        return true
      }
      return false
    }
    const unsubscribe = useServerVpnStore.subscribe((store) => settle(store.state?.status.phase))
    const timer = setTimeout(() => {
      unsubscribe()
      resolve(phaseNow() === 'connected')
    }, SETTLE_TIMEOUT_MS)
    settle(phaseNow())
  })
}

async function gateReason(serverId: string): Promise<VpnGateRequest['reason'] | null> {
  if (!useServerVpnStore.getState().state) {
    // A server clicked before the VPN row has loaded its state.
    await refreshVpnState()
  }
  const cached = useServerVpnStore.getState().state
  if (
    !cached?.platformSupported ||
    !cached.profile ||
    !cached.settings.serverIds.includes(serverId)
  ) {
    return null
  }
  // Fresh addresses and status: the server's IP may have moved since the list was last resolved.
  await refreshVpnState()
  const connected = await vpnSettled()
  const state = useServerVpnStore.getState().state
  if (!state) {
    return null
  }
  if (state.status.phase === 'disconnected') {
    return 'vpn-off'
  }
  // Still coming up after the timeout: try the server anyway rather than hold it back.
  if (!connected || state.active?.mode === 'full') {
    return null
  }
  const entry = state.entries.find((item) => item.source === 'server' && item.id === serverId)
  // An unresolvable host cannot be routed either way; let the connection report the failure.
  if (!entry || entry.ips.length === 0) {
    return null
  }
  return entry.ips.every((ip) => state.active?.routes.includes(ip)) ? null : 'not-applied'
}

/** Connects a saved server, first offering to start or re-apply the VPN it is set to go through. */
export async function connectServerThroughVpn(
  serverId: string,
  ask: (request: VpnGateRequest) => Promise<VpnGateAnswer>
): Promise<void> {
  const reason = await gateReason(serverId)
  if (reason) {
    const answer = await ask({ serverLabel: profileById(serverId)?.label ?? '', reason })
    if (answer === null) {
      return
    }
    if (answer === 'vpn' && !((await connectVpn()) && (await vpnSettled()))) {
      return
    }
  }
  await connectServer(serverId)
}
