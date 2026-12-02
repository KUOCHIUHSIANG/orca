import { useEffect, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { VpnRouteEntry, VpnSettings } from '../../../../shared/server-files-vpn-types'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useServerFilesStore } from './server-files-store'
import { vpnProblemText } from './server-files-vpn-store'
import { serverEndpointText } from './ServerWorkspace'

// Same rule as the main process: an IPv4 address or a domain name.
const HOST_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/

function ResolvedAddresses(props: {
  entry: VpnRouteEntry | undefined
  /** Off when IPv6 is blocked while connected, so the host is always reached over IPv4. */
  warnIpv6: boolean
}): React.JSX.Element {
  const { entry } = props
  const t = useTranslate()
  const problem = vpnProblemText(entry?.problem ?? null, t)
  return (
    <span className="block min-w-0">
      <span
        title={entry?.ips.join('\n')}
        className={cn(
          'block truncate font-mono text-2xs',
          problem ? 'text-destructive' : 'text-muted-foreground'
        )}
      >
        {entry
          ? (problem ?? entry.ips.join(', '))
          : t('auto.components.serverFiles.vpn.resolving', 'Resolving…')}
      </span>
      {props.warnIpv6 && entry?.ipv6 && !problem ? (
        <span
          title={t(
            'auto.components.serverFiles.vpn.ipv6BypassHint',
            'The VPN only carries IPv4. On networks with IPv6, such as a 5G hotspot, apps may reach this host over IPv6 and skip the VPN, so it sees your own IP instead of the company’s. If that gets you blocked, set Configure IPv6 to Link-local only in System Settings › Network › Wi-Fi › Details › TCP/IP for a while.'
          )}
          className="block truncate text-2xs text-status-warning"
        >
          {t('auto.components.serverFiles.vpn.ipv6Bypass', 'Skips the VPN over IPv6')}
        </span>
      ) : null}
    </span>
  )
}

function DestinationAdder(props: {
  draft: VpnSettings
  onAdd: (host: string, label: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [host, setHost] = useState('')
  const [label, setLabel] = useState('')
  const trimmed = host.trim()
  const duplicate = props.draft.destinations.some(
    (destination) => destination.host.toLowerCase() === trimmed.toLowerCase()
  )
  const invalid = trimmed !== '' && (!HOST_PATTERN.test(trimmed) || trimmed.length > 253)
  const add = (): void => {
    if (!trimmed || invalid || duplicate) {
      return
    }
    props.onAdd(trimmed, label.trim())
    setHost('')
    setLabel('')
  }
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <Input
          value={host}
          placeholder={t('auto.components.serverFiles.vpn.hostPlaceholder', 'IP or domain')}
          variant="code"
          className="h-8 flex-1"
          onChange={(e) => setHost(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
        <Input
          value={label}
          placeholder={t('auto.components.serverFiles.vpn.labelPlaceholder', 'Note (optional)')}
          className="h-8 flex-1"
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
        <Button
          variant="outline"
          size="sm"
          disabled={!trimmed || invalid || duplicate}
          onClick={add}
        >
          <Plus />
          {t('auto.components.serverFiles.vpn.add', 'Add')}
        </Button>
      </div>
      {invalid || duplicate ? (
        <p className="text-xs text-destructive">
          {duplicate
            ? t('auto.components.serverFiles.vpn.duplicate', 'Already in the list')
            : t(
                'auto.components.serverFiles.vpn.badHost',
                'Enter an IPv4 address or a domain name'
              )}
        </p>
      ) : null}
    </div>
  )
}

/** Resolves the list as it is edited, so addresses show before Save. */
function useRoutePreview(draft: VpnSettings, saved: VpnRouteEntry[]): VpnRouteEntry[] {
  const [preview, setPreview] = useState(saved)
  useEffect(() => {
    let current = true
    void window.api.serverFiles.vpnPreview(draft).then((result) => {
      if (current && result.ok) {
        setPreview(result.value)
      }
    })
    return () => {
      current = false
    }
  }, [draft])
  return preview
}

/** Which servers and other hosts split mode sends through the VPN, with what each resolves to. */
export function VpnRouteFields(props: {
  saved: VpnRouteEntry[]
  draft: VpnSettings
  onChange: (next: VpnSettings) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { draft, onChange } = props
  const profiles = useServerFilesStore((s) => s.profiles) ?? []
  const entries = useRoutePreview(draft, props.saved)
  const entryFor = (source: VpnRouteEntry['source'], id: string): VpnRouteEntry | undefined =>
    entries.find((entry) => entry.source === source && entry.id === id)
  const toggleServer = (serverId: string, checked: boolean): void =>
    onChange({
      ...draft,
      serverIds: checked
        ? [...draft.serverIds, serverId]
        : draft.serverIds.filter((id) => id !== serverId)
    })
  return (
    <div className={cn('space-y-4', draft.mode === 'full' && 'opacity-60')}>
      <section className="space-y-2">
        <h3 className="text-sm font-medium">
          {t('auto.components.serverFiles.vpn.serversTitle', 'Servers through the VPN')}
        </h3>
        {profiles.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {t('auto.components.serverFiles.list.empty', 'No servers yet')}
          </p>
        ) : (
          <div className="divide-y divide-border rounded-md border border-border">
            {profiles.map((profile) => {
              const checked = draft.serverIds.includes(profile.id)
              return (
                <label
                  key={profile.id}
                  className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-accent"
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={(value) => toggleServer(profile.id, value === true)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px]">{profile.label}</span>
                    <span className="block truncate font-mono text-2xs text-muted-foreground">
                      {serverEndpointText(profile)}
                    </span>
                  </span>
                  {checked ? (
                    <span className="w-40 shrink-0 text-right">
                      <ResolvedAddresses
                        entry={entryFor('server', profile.id)}
                        warnIpv6={!draft.blockIpv6}
                      />
                    </span>
                  ) : null}
                </label>
              )
            })}
          </div>
        )}
      </section>
      <section className="space-y-2">
        <h3 className="text-sm font-medium">
          {t('auto.components.serverFiles.vpn.destinationsTitle', 'Other destinations')}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t(
            'auto.components.serverFiles.vpn.destinationsHint',
            'Databases, admin sites or any host that only lets the company’s IP in. Domains are looked up again on every connect.'
          )}
        </p>
        {draft.destinations.length > 0 ? (
          <div className="divide-y divide-border rounded-md border border-border">
            {draft.destinations.map((destination) => (
              <div key={destination.id} className="flex items-center gap-3 py-1.5 pr-1.5 pl-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-xs">{destination.host}</span>
                  {destination.label ? (
                    <span className="block truncate text-2xs text-muted-foreground">
                      {destination.label}
                    </span>
                  ) : null}
                </span>
                <span className="w-40 shrink-0 text-right">
                  <ResolvedAddresses
                    entry={entryFor('destination', destination.id)}
                    warnIpv6={!draft.blockIpv6}
                  />
                </span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('auto.components.serverFiles.vpn.removeDestination', 'Remove')}
                  onClick={() =>
                    onChange({
                      ...draft,
                      destinations: draft.destinations.filter((d) => d.id !== destination.id)
                    })
                  }
                >
                  <X />
                </Button>
              </div>
            ))}
          </div>
        ) : null}
        <DestinationAdder
          draft={draft}
          onAdd={(host, label) =>
            onChange({
              ...draft,
              destinations: [...draft.destinations, { id: createBrowserUuid(), host, label }]
            })
          }
        />
      </section>
    </div>
  )
}
