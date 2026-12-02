import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import type { VpnGateAnswer, VpnGateRequest } from './server-files-vpn-gate'

/** Asked before connecting a server that is set to go through the VPN when the VPN can't carry it. */
export function ServerVpnGateDialog(props: {
  request: VpnGateRequest | null
  onSettle: (answer: VpnGateAnswer) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { request, onSettle } = props
  const notApplied = request?.reason === 'not-applied'
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && onSettle(null)}>
      <DialogContent showCloseButton={false} className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {t('auto.components.serverFiles.vpn.gateTitle', '{{value0}} goes through the VPN', {
              value0: request?.serverLabel ?? ''
            })}
          </DialogTitle>
          <DialogDescription>
            {notApplied
              ? t(
                  'auto.components.serverFiles.vpn.gateNotApplied',
                  'The VPN was connected before this server joined its list, so the server does not go through it yet. Reconnecting the VPN interrupts connections that use it for a few seconds.'
                )
              : t(
                  'auto.components.serverFiles.vpn.gateOff',
                  'This server is set to connect through the company VPN, but the VPN is not connected. The server may refuse a direct connection.'
                )}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onSettle(null)}>
            {t('auto.components.serverFiles.dialog.cancel', 'Cancel')}
          </Button>
          <Button variant="outline" onClick={() => onSettle('direct')}>
            {t('auto.components.serverFiles.vpn.gateDirect', 'Connect directly')}
          </Button>
          <Button onClick={() => onSettle('vpn')}>
            {notApplied
              ? t('auto.components.serverFiles.vpn.gateReconnect', 'Reconnect the VPN and continue')
              : t('auto.components.serverFiles.vpn.gateConnect', 'Connect the VPN and continue')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
