import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import type { ServerProfile, ServerProfileSummary } from '../../../../shared/server-files-types'
import { ServerProfileEditor, type ProfileTab } from './ServerProfileEditor'

export type ProfileDialogRequest = {
  profile: ServerProfileSummary | null
  tab: ProfileTab
  /** A new connection's starting draft, e.g. a copy of another server. */
  initial?: ServerProfile
}

type ProfileDialogProps = {
  onClose: () => void
  onSaved: (profile: ServerProfileSummary) => void
  onDeleted: (serverId: string) => void
}

function ProfileDialogBody(
  props: ProfileDialogProps & { request: ProfileDialogRequest }
): React.JSX.Element {
  const { request, onClose } = props
  const t = useTranslate()
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {request.profile
            ? t('auto.components.serverFiles.profile.editTitle', 'Connection settings')
            : t('auto.components.serverFiles.profile.newTitle', 'New connection')}
        </DialogTitle>
      </DialogHeader>
      <ServerProfileEditor
        layout="dialog"
        profile={request.profile}
        initial={request.initial}
        tab={request.tab}
        onSaved={(profile) => {
          props.onSaved(profile)
          onClose()
        }}
        onDeleted={(serverId) => {
          props.onDeleted(serverId)
          onClose()
        }}
        onCancel={onClose}
      />
    </>
  )
}

export function ServerProfileDialog(
  props: ProfileDialogProps & { request: ProfileDialogRequest | null }
): React.JSX.Element {
  const { request, ...handlers } = props
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && handlers.onClose()}>
      <DialogContent className="sm:max-w-2xl" scrollable>
        {request ? (
          // Keyed so a draft never leaks from one connection into another.
          <ProfileDialogBody
            key={request.profile?.id ?? request.initial?.id ?? 'new'}
            request={request}
            {...handlers}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
