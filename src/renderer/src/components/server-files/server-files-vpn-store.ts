import { toast } from 'sonner'
import { create } from 'zustand'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { ServerFilesError, ServerFilesResult } from '../../../../shared/server-files-types'
import type {
  VpnRouteEntry,
  VpnSettings,
  VpnState,
  VpnStatus
} from '../../../../shared/server-files-vpn-types'
import { errorSummary } from './server-files-messages'

type ServerVpnStore = {
  state: VpnState | null
  /** A connect, disconnect or import is waiting on the main process. */
  busy: boolean
  setState: (state: VpnState) => void
  setStatus: (status: VpnStatus) => void
  setBusy: (busy: boolean) => void
}

export const useServerVpnStore = create<ServerVpnStore>((set) => ({
  state: null,
  busy: false,
  setState: (state) => set({ state }),
  setStatus: (status) => set((store) => (store.state ? { state: { ...store.state, status } } : {})),
  setBusy: (busy) => set({ busy })
}))

export function vpnErrorText(error: ServerFilesError): string {
  const detail = error.detail ?? ''
  switch (error.vpn) {
    case 'unsupported-platform':
      return translate('auto.components.serverFiles.vpn.unsupported', 'The VPN works on macOS only')
    case 'openvpn-missing':
      return translate(
        'auto.components.serverFiles.vpn.openvpnMissing',
        'openvpn is not installed. Run brew install openvpn in a terminal.'
      )
    case 'profile-missing':
      return translate(
        'auto.components.serverFiles.vpn.profileMissing',
        'Import the .ovpn profile first'
      )
    case 'profile-unsupported':
      return translate(
        'auto.components.serverFiles.vpn.profileUnsupported',
        'The profile uses a setting Orca does not run: {{value0}}',
        { value0: detail || error.message }
      )
    case 'cannot-encrypt':
      return translate(
        'auto.components.serverFiles.vpn.cannotEncrypt',
        'This computer cannot encrypt the profile, so it was not saved'
      )
    case 'no-routes':
      return translate(
        'auto.components.serverFiles.vpn.noRoutes',
        'Choose at least one server or destination to send through the VPN'
      )
    case 'start-failed':
      return translate(
        'auto.components.serverFiles.vpn.startFailed',
        'OpenVPN did not start: {{value0}}',
        {
          value0: detail || error.message
        }
      )
    case undefined:
      return errorSummary(error)
  }
}

export function vpnProblemText(problem: VpnRouteEntry['problem'], t: Translate): string | null {
  switch (problem) {
    case 'unresolved':
      return t('auto.components.serverFiles.vpn.unresolved', 'Could not resolve')
    case 'ipv6-only':
      return t('auto.components.serverFiles.vpn.ipv6Only', 'IPv6 only; cannot be routed')
    case 'no-host':
      return t('auto.components.serverFiles.vpn.noHost', 'The SSH config names no host')
    case null:
      return null
  }
}

async function runVpn(
  call: () => Promise<ServerFilesResult<VpnState>>,
  options: { busy?: boolean } = {}
): Promise<boolean> {
  const store = useServerVpnStore.getState()
  if (options.busy) {
    store.setBusy(true)
  }
  try {
    const result = await call()
    if (result.ok) {
      useServerVpnStore.getState().setState(result.value)
      return true
    }
    if (result.error.code !== 'cancelled') {
      toast.error(vpnErrorText(result.error))
    }
    return false
  } finally {
    if (options.busy) {
      useServerVpnStore.getState().setBusy(false)
    }
  }
}

export function refreshVpnState(): Promise<boolean> {
  return runVpn(() => window.api.serverFiles.vpnState())
}

export function saveVpnSettings(settings: VpnSettings): Promise<boolean> {
  return runVpn(() => window.api.serverFiles.vpnSaveSettings(settings))
}

export function importVpnProfile(): Promise<boolean> {
  return runVpn(() => window.api.serverFiles.vpnImportProfile(), { busy: true })
}

export function removeVpnProfile(): Promise<boolean> {
  return runVpn(() => window.api.serverFiles.vpnRemoveProfile())
}

export function connectVpn(): Promise<boolean> {
  const prompt = translate(
    'auto.components.serverFiles.vpn.adminPrompt',
    'Orca needs your Mac password to start the VPN (OpenVPN).'
  )
  return runVpn(() => window.api.serverFiles.vpnConnect({ prompt }), { busy: true })
}

export function disconnectVpn(): Promise<boolean> {
  const prompt = translate(
    'auto.components.serverFiles.vpn.adminStopPrompt',
    'Orca needs your Mac password to stop the VPN (OpenVPN).'
  )
  return runVpn(() => window.api.serverFiles.vpnDisconnect({ prompt }), { busy: true })
}
