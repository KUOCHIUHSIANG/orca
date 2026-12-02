import { useEffect, useState } from 'react'
import { Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { VpnPhase, VpnState } from '../../../../shared/server-files-vpn-types'
import { ServerVpnDialog } from './ServerVpnDialog'
import {
  connectVpn,
  disconnectVpn,
  refreshVpnState,
  useServerVpnStore
} from './server-files-vpn-store'

// A changed DNS answer only shows up when the list is looked up again.
const RECHECK_MS = 5 * 60_000

function dotClass(state: VpnState): string {
  switch (state.status.phase) {
    case 'connected':
      return 'bg-status-success'
    case 'starting':
    case 'connecting':
    case 'reconnecting':
      return 'bg-status-warning'
    case 'disconnected':
      return state.status.error ? 'bg-destructive' : 'bg-muted-foreground/40'
  }
}

function statusText(state: VpnState, t: Translate): string {
  const { status, active } = state
  switch (status.phase) {
    case 'starting':
      return t('auto.components.serverFiles.vpn.starting', 'Waiting for your password…')
    case 'connecting':
      return t('auto.components.serverFiles.vpn.connecting', 'Connecting…')
    case 'reconnecting':
      return t('auto.components.serverFiles.vpn.reconnecting', 'Reconnecting…')
    case 'connected':
      return active?.mode === 'full'
        ? t('auto.components.serverFiles.vpn.connectedFull', '{{value0}} · all traffic', {
            value0: status.tunnelIp ?? ''
          })
        : t('auto.components.serverFiles.vpn.connectedSplit', '{{value0}} · {{value1}} addresses', {
            value0: status.tunnelIp ?? '',
            value1: String(active?.routes.length ?? 0)
          })
    case 'disconnected':
      return state.profile
        ? t('auto.components.serverFiles.vpn.disconnected', 'Not connected')
        : t('auto.components.serverFiles.vpn.notSetUp', 'Not set up')
  }
}

function useVpnState(): void {
  useEffect(() => {
    void refreshVpnState()
    let lastPhase: VpnPhase | null = null
    const unsubscribe = window.api.serverFiles.onVpnStatus((status) => {
      useServerVpnStore.getState().setStatus(status)
      // What the tunnel was started with only changes when it comes up or goes down.
      if (
        status.phase !== lastPhase &&
        (status.phase === 'connected' || status.phase === 'disconnected')
      ) {
        void refreshVpnState()
      }
      lastPhase = status.phase
    })
    const stopRecheck = installWindowVisibilityInterval({
      intervalMs: RECHECK_MS,
      run: () => {
        if (useServerVpnStore.getState().state?.status.phase === 'connected') {
          void refreshVpnState()
        }
      }
    })
    return () => {
      unsubscribe()
      stopRecheck()
    }
  }, [])
}

/** Marks a saved server whose host goes through the VPN. */
export function ServerVpnBadge({ serverId }: { serverId: string }): React.JSX.Element | null {
  const t = useTranslate()
  const routed = useServerVpnStore((s) => s.state?.settings.serverIds.includes(serverId) ?? false)
  return routed ? (
    <span className="shrink-0 rounded-full border border-border px-1.5 text-3xs leading-4 text-muted-foreground">
      {t('auto.components.serverFiles.vpn.title', 'VPN')}
    </span>
  ) : null
}

export function ServerVpnPanel(): React.JSX.Element | null {
  useVpnState()
  const t = useTranslate()
  const state = useServerVpnStore((s) => s.state)
  const busy = useServerVpnStore((s) => s.busy)
  const [settingsOpen, setSettingsOpen] = useState(false)
  if (!state?.platformSupported) {
    return null
  }
  const { phase, error } = state.status
  const running = phase !== 'disconnected'
  return (
    <div className="shrink-0 border-t border-border px-3 py-2">
      <div className="flex items-center gap-2">
        <span className={cn('size-2 shrink-0 rounded-full', dotClass(state))} />
        <span className="min-w-0 flex-1 truncate text-[13px]">
          {t('auto.components.serverFiles.vpn.title', 'VPN')}
          <span className="ml-1.5 text-2xs text-muted-foreground">
            {state.settings.mode === 'full'
              ? t('auto.components.serverFiles.vpn.fullShort', 'everything')
              : t('auto.components.serverFiles.vpn.splitShort', 'split')}
          </span>
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('auto.components.serverFiles.vpn.settings', 'VPN settings')}
              onClick={() => setSettingsOpen(true)}
            >
              <Settings2 />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {t('auto.components.serverFiles.vpn.settings', 'VPN settings')}
          </TooltipContent>
        </Tooltip>
        {state.profile ? (
          <Button
            variant="outline"
            size="xs"
            disabled={busy || phase === 'starting'}
            onClick={() => void (running ? disconnectVpn() : connectVpn())}
          >
            {running
              ? t('auto.components.serverFiles.vpn.disconnect', 'Disconnect')
              : t('auto.components.serverFiles.vpn.connect', 'Connect')}
          </Button>
        ) : (
          <Button variant="outline" size="xs" onClick={() => setSettingsOpen(true)}>
            {t('auto.components.serverFiles.vpn.setUp', 'Set up')}
          </Button>
        )}
      </div>
      {/* Indented past the dot so it lines up under the title. */}
      <p className="mt-0.5 truncate pl-4 text-2xs text-muted-foreground tabular-nums">
        {statusText(state, t)}
      </p>
      {state.stale && phase === 'connected' ? (
        <p className="mt-1 pl-4 text-2xs text-status-warning">
          {t('auto.components.serverFiles.vpn.stale', 'The list or an address changed.')}{' '}
          <Button
            variant="link"
            size="inlineInherit"
            disabled={busy}
            onClick={() => void connectVpn()}
          >
            {t('auto.components.serverFiles.vpn.reconnectToApply', 'Reconnect to apply')}
          </Button>
        </p>
      ) : null}
      {error && phase === 'disconnected' ? (
        <p
          className="mt-1 line-clamp-2 pl-4 text-2xs text-destructive"
          title={state.status.log.join('\n')}
        >
          {error}
        </p>
      ) : null}
      <ServerVpnDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  )
}
