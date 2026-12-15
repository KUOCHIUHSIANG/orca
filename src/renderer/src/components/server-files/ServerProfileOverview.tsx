import { useState } from 'react'
import { CopyPlus, SquareTerminal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import type { ServerProfileSummary } from '../../../../shared/server-files-types'
import { ServerProfileEditor } from './ServerProfileEditor'
import { serverEndpointText } from './ServerWorkspace'

/** A server that is not connected: its settings, editable in place, until Connect is pressed. */
export function ServerProfileOverview(props: {
  profile: ServerProfileSummary
  onConnect: () => void
  onCopy: () => void
  onSaved: (profile: ServerProfileSummary) => void
  onDeleted: (serverId: string) => void
}): React.JSX.Element {
  const { profile } = props
  const t = useTranslate()
  const [dirty, setDirty] = useState(false)
  const connect = (
    <Button size="sm" disabled={dirty} onClick={props.onConnect}>
      <SquareTerminal />
      {t('auto.components.serverFiles.workspace.connect', 'Connect')}
    </Button>
  )
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-3 py-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{profile.label}</div>
          <div className="truncate font-mono text-xs text-muted-foreground">
            {serverEndpointText(profile)}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={props.onCopy}>
            <CopyPlus />
            {t('auto.components.serverFiles.profile.copyAsNew', 'Copy as new connection')}
          </Button>
          {dirty ? (
            <Tooltip>
              <TooltipTrigger asChild>
                {/* A disabled button gets no pointer events, so the tooltip sits on a wrapper. */}
                <span tabIndex={0}>{connect}</span>
              </TooltipTrigger>
              <TooltipContent>
                {t(
                  'auto.components.serverFiles.profile.saveBeforeConnect',
                  'Save or discard the changes first'
                )}
              </TooltipContent>
            </Tooltip>
          ) : (
            connect
          )}
        </div>
      </div>
      <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto max-w-2xl space-y-4">
          <ServerProfileEditor
            key={profile.id}
            layout="inline"
            profile={profile}
            tab="connection"
            onSaved={props.onSaved}
            onDeleted={props.onDeleted}
            onDirtyChange={setDirty}
          />
        </div>
      </div>
    </div>
  )
}
