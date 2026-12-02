import { useId, useState } from 'react'
import { toast } from 'sonner'
import { TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useTranslate } from '@/i18n/use-translate'
import type { VpnMode, VpnSettings, VpnState } from '../../../../shared/server-files-vpn-types'
import { useServerFilesPrompts } from './server-files-prompts-context'
import {
  importVpnProfile,
  removeVpnProfile,
  saveVpnSettings,
  useServerVpnStore
} from './server-files-vpn-store'
import { VpnRouteFields } from './ServerVpnRouteFields'

function ModeOption(props: { value: VpnMode; title: string; note: string }): React.JSX.Element {
  const id = useId()
  return (
    <div className="flex items-start gap-3 rounded-lg border border-border p-3 has-[[data-state=checked]]:border-foreground/60 has-[[data-state=checked]]:bg-accent">
      <RadioGroupItem id={id} value={props.value} className="mt-0.5" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Label htmlFor={id} variant="control">
          {props.title}
        </Label>
        <p className="text-xs text-muted-foreground">{props.note}</p>
      </div>
    </div>
  )
}

function BlockIpv6Option(props: {
  checked: boolean
  onChange: (checked: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  return (
    <div className="flex items-start gap-3 rounded-lg border border-border p-3">
      <Checkbox
        id={id}
        checked={props.checked}
        onCheckedChange={(value) => props.onChange(value === true)}
        className="mt-0.5"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Label htmlFor={id} variant="control">
          {t(
            'auto.components.serverFiles.vpn.blockIpv6Title',
            'Turn off IPv6 while connected (recommended)'
          )}
        </Label>
        <p className="text-xs text-muted-foreground">
          {t(
            'auto.components.serverFiles.vpn.blockIpv6Note',
            'The VPN only carries IPv4. While it is connected this Mac uses IPv4 only, so sites that also have IPv6 cannot be reached around the VPN. Everything else keeps working over IPv4, and IPv6 comes back when you disconnect.'
          )}
        </p>
      </div>
    </div>
  )
}

function ProfileSection({ state }: { state: VpnState }): React.JSX.Element {
  const t = useTranslate()
  const prompts = useServerFilesPrompts()
  const busy = useServerVpnStore((s) => s.busy)
  const remove = async (): Promise<void> => {
    const confirmed = await prompts.confirmPaths({
      title: t('auto.components.serverFiles.vpn.removeProfileTitle', 'Remove the VPN profile?'),
      message: t(
        'auto.components.serverFiles.vpn.removeProfileMessage',
        'Only the encrypted copy Orca keeps is deleted. A VPN that is already connected stays connected.'
      ),
      paths: [],
      confirmLabel: t('auto.components.serverFiles.vpn.removeProfile', 'Remove profile'),
      destructive: true
    })
    if (confirmed) {
      await removeVpnProfile()
    }
  }
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">
        {t('auto.components.serverFiles.vpn.profileTitle', 'Profile')}
      </h3>
      <div className="flex items-center gap-2 rounded-md border border-border px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-xs">
          {state.profile ? (
            <span className="font-mono">{state.profile.remote}</span>
          ) : (
            <span className="text-muted-foreground">
              {t('auto.components.serverFiles.vpn.noProfile', 'No .ovpn profile imported yet')}
            </span>
          )}
        </span>
        {/* Import first, so the dialog's initial focus never lands on Remove. */}
        <Button variant="outline" size="xs" disabled={busy} onClick={() => void importVpnProfile()}>
          {state.profile
            ? t('auto.components.serverFiles.vpn.reimport', 'Import again…')
            : t('auto.components.serverFiles.vpn.import', 'Import .ovpn…')}
        </Button>
        {state.profile ? (
          <Button variant="ghost" size="xs" onClick={() => void remove()}>
            {t('auto.components.serverFiles.vpn.removeProfile', 'Remove profile')}
          </Button>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          'auto.components.serverFiles.vpn.profileHint',
          'Stored encrypted on this Mac. The file picker opens in OpenVPN Connect’s profile folder when it exists.'
        )}
      </p>
      {state.openvpnPath ? null : (
        <p className="flex items-start gap-1.5 text-xs text-destructive">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          {t(
            'auto.components.serverFiles.vpn.openvpnMissing',
            'openvpn is not installed. Run brew install openvpn in a terminal.'
          )}
        </p>
      )}
    </section>
  )
}

function OpenvpnLog({ lines }: { lines: string[] }): React.JSX.Element | null {
  const t = useTranslate()
  if (lines.length === 0) {
    return null
  }
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">
        {t('auto.components.serverFiles.vpn.logTitle', 'Recent OpenVPN log')}
      </h3>
      <pre className="scrollbar-sleek max-h-40 overflow-auto rounded-md border border-border p-2 font-mono text-2xs whitespace-pre-wrap text-muted-foreground">
        {lines.join('\n')}
      </pre>
    </section>
  )
}

function VpnSettingsBody(props: { state: VpnState; onClose: () => void }): React.JSX.Element {
  const t = useTranslate()
  const { state, onClose } = props
  const [draft, setDraft] = useState<VpnSettings>(state.settings)
  const [saving, setSaving] = useState(false)
  const save = async (): Promise<void> => {
    setSaving(true)
    const saved = await saveVpnSettings(draft)
    setSaving(false)
    if (!saved) {
      return
    }
    if (useServerVpnStore.getState().state?.stale) {
      toast(
        t(
          'auto.components.serverFiles.vpn.savedReconnect',
          'Saved. Reconnect the VPN to apply the change.'
        )
      )
    }
    onClose()
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('auto.components.serverFiles.vpn.title', 'VPN')}</DialogTitle>
      </DialogHeader>
      <div className="space-y-5">
        <ProfileSection state={state} />
        <section className="space-y-2">
          <h3 className="text-sm font-medium">
            {t('auto.components.serverFiles.vpn.modeTitle', 'Mode')}
          </h3>
          <RadioGroup
            value={draft.mode}
            onValueChange={(value) =>
              setDraft({ ...draft, mode: value === 'full' ? 'full' : 'split' })
            }
          >
            <ModeOption
              value="split"
              title={t('auto.components.serverFiles.vpn.splitTitle', 'Split (recommended)')}
              note={t(
                'auto.components.serverFiles.vpn.splitNote',
                'Only the servers and destinations below go through the company. LINE, monday and everything else stay on your own connection.'
              )}
            />
            <ModeOption
              value="full"
              title={t('auto.components.serverFiles.vpn.fullTitle', 'Everything')}
              note={t(
                'auto.components.serverFiles.vpn.fullNote',
                'All traffic goes through the company, as OpenVPN Connect does. A fallback for when the list misses something.'
              )}
            />
          </RadioGroup>
          <BlockIpv6Option
            checked={draft.blockIpv6}
            onChange={(blockIpv6) => setDraft({ ...draft, blockIpv6 })}
          />
        </section>
        <VpnRouteFields saved={state.entries} draft={draft} onChange={setDraft} />
        <OpenvpnLog lines={state.status.log} />
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          {t('auto.components.serverFiles.dialog.cancel', 'Cancel')}
        </Button>
        <Button disabled={saving} onClick={() => void save()}>
          {t('auto.components.serverFiles.profile.save', 'Save')}
        </Button>
      </DialogFooter>
    </>
  )
}

export function ServerVpnDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
}): React.JSX.Element {
  const state = useServerVpnStore((s) => s.state)
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-2xl" scrollable>
        {props.open && state ? (
          <VpnSettingsBody state={state} onClose={() => props.onOpenChange(false)} />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
