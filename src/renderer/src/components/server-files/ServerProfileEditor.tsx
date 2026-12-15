import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { defaultCommandTemplates } from '../../../../shared/server-files-command-template'
import { normalizeRemotePath } from '../../../../shared/server-files-paths'
import type { ServerProfile, ServerProfileSummary } from '../../../../shared/server-files-types'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { ServerProfileConnectionFields, type PasswordDraft } from './ServerProfileConnectionFields'
import { ProjectsFields, ProtectedPathsFields, TemplatesFields } from './ServerProfileListFields'
import { errorSummary } from './server-files-messages'
import { useServerFilesPrompts } from './server-files-prompts-context'
import { toProfile } from './server-files-store'

export type ProfileTab = 'connection' | 'protected' | 'projects' | 'templates'

/** A manual host signing in with a specific key file: how the company's GCP servers are reached. */
export function newServerProfile(): ServerProfile {
  return {
    id: createBrowserUuid(),
    label: '',
    endpoint: { kind: 'manual', host: '', port: 22, username: '' },
    auth: 'key',
    identityFile: '',
    startPath: '',
    downloadDir: '',
    protectedPaths: [],
    projects: [],
    commandTemplates: defaultCommandTemplates(createBrowserUuid, {
      stop: translate('auto.components.serverFiles.templates.stop', 'Stop service'),
      restart: translate('auto.components.serverFiles.templates.restart', 'Restart service'),
      status: translate('auto.components.serverFiles.templates.status', 'Service status'),
      backupDatabase: translate(
        'auto.components.serverFiles.templates.backupDatabase',
        'Back up database'
      )
    })
  }
}

/** Everything but the saved password (kept apart, encrypted) under a new id, for a sibling server. */
export function copyServerProfile(profile: ServerProfile): ServerProfile {
  return {
    ...profile,
    id: createBrowserUuid(),
    label: translate('auto.components.serverFiles.profile.copyLabel', '{{value0}} copy', {
      value0: profile.label
    }),
    protectedPaths: [...profile.protectedPaths],
    projects: profile.projects.map((project) => ({ ...project, id: createBrowserUuid() })),
    commandTemplates: profile.commandTemplates.map((template) => ({
      ...template,
      id: createBrowserUuid()
    }))
  }
}

/** What the server would reject, so Save can say why before it is pressed. */
function validationError(draft: ServerProfile, t: Translate): string | null {
  if (!draft.label.trim()) {
    return t('auto.components.serverFiles.profile.needName', 'Give the connection a name')
  }
  if (draft.endpoint.kind === 'ssh-config' ? !draft.endpoint.alias : !draft.endpoint.host) {
    return t('auto.components.serverFiles.profile.needHost', 'Choose a host')
  }
  if (
    draft.endpoint.kind === 'manual' &&
    (draft.endpoint.port < 1 || draft.endpoint.port > 65_535)
  ) {
    return t('auto.components.serverFiles.profile.badPort', 'The port must be between 1 and 65535')
  }
  const remotePaths = [
    ...draft.protectedPaths.filter((path) => path.trim()),
    ...draft.projects
      .flatMap((project) => [project.projectPath, project.backupPath])
      .filter(Boolean),
    ...(draft.startPath ? [draft.startPath] : [])
  ]
  if (remotePaths.some((path) => normalizeRemotePath(path.trim()) === null)) {
    return t('auto.components.serverFiles.profile.absolutePaths', 'Server paths must start with /')
  }
  if (draft.projects.some((project) => !project.name.trim())) {
    return t('auto.components.serverFiles.profile.needProjectName', 'Every project needs a name')
  }
  if (
    draft.commandTemplates.some((template) => !template.label.trim() || !template.command.trim())
  ) {
    return t(
      'auto.components.serverFiles.profile.needTemplate',
      'Every command needs a name and a command'
    )
  }
  return null
}

const NO_PASSWORD_CHANGE: PasswordDraft = { value: '', touched: false }

/**
 * A connection's settings: in the dialog for new connections and connected servers, and inline
 * on the page for a server that is not connected. Remount (key) per connection.
 */
export function ServerProfileEditor(props: {
  profile: ServerProfileSummary | null
  /** A new connection's starting draft, e.g. a copy of another; ignored when editing. */
  initial?: ServerProfile
  tab: ProfileTab
  layout: 'dialog' | 'inline'
  onSaved: (profile: ServerProfileSummary) => void
  onDeleted: (serverId: string) => void
  /** Dialog only. */
  onCancel?: () => void
  onDirtyChange?: (dirty: boolean) => void
}): React.JSX.Element {
  const { profile, layout, onDirtyChange } = props
  const t = useTranslate()
  const prompts = useServerFilesPrompts()
  const saved = profile ? toProfile(profile) : null
  const [draft, setDraft] = useState<ServerProfile>(
    () => saved ?? props.initial ?? newServerProfile()
  )
  const [password, setPassword] = useState<PasswordDraft>(NO_PASSWORD_CHANGE)
  const [tab, setTab] = useState<ProfileTab>(props.tab)
  const [canSavePasswords, setCanSavePasswords] = useState(true)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    void window.api.serverFiles
      .canSavePasswords()
      .then((result) => setCanSavePasswords(result.ok && result.value))
  }, [])
  const dirty = !saved || password.touched || JSON.stringify(draft) !== JSON.stringify(saved)
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange])

  const error = validationError(draft, t)
  const save = async (): Promise<void> => {
    if (error) {
      return
    }
    setSaving(true)
    const next: ServerProfile = {
      ...draft,
      label: draft.label.trim(),
      protectedPaths: draft.protectedPaths.map((path) => path.trim()).filter(Boolean)
    }
    const result = await window.api.serverFiles.saveProfile({
      profile: next,
      ...(password.touched ? { password: password.value || null } : {})
    })
    setSaving(false)
    if (!result.ok) {
      toast.error(errorSummary(result.error))
      return
    }
    setDraft(toProfile(result.value))
    setPassword(NO_PASSWORD_CHANGE)
    props.onSaved(result.value)
  }
  const remove = async (): Promise<void> => {
    if (!profile) {
      return
    }
    const confirmed = await prompts.confirmPaths({
      title: t(
        'auto.components.serverFiles.profile.deleteTitle',
        'Delete the connection “{{value0}}”?',
        { value0: profile.label }
      ),
      message: t(
        'auto.components.serverFiles.profile.deleteMessage',
        'Only this saved connection and its password are removed. Nothing on the server changes.'
      ),
      paths: [],
      confirmLabel: t('auto.components.serverFiles.profile.delete', 'Delete connection'),
      destructive: true
    })
    if (!confirmed) {
      return
    }
    const result = await window.api.serverFiles.deleteProfile({ serverId: profile.id })
    if (!result.ok) {
      toast.error(errorSummary(result.error))
      return
    }
    props.onDeleted(profile.id)
  }

  const footer = (
    <>
      {profile ? (
        <Button variant="ghost" onClick={() => void remove()}>
          {t('auto.components.serverFiles.profile.delete', 'Delete connection')}
        </Button>
      ) : (
        <span />
      )}
      <div className="flex items-center gap-2">
        {error ? <span className="text-xs text-muted-foreground">{error}</span> : null}
        {layout === 'dialog' ? (
          <Button variant="ghost" onClick={props.onCancel}>
            {t('auto.components.serverFiles.dialog.cancel', 'Cancel')}
          </Button>
        ) : saved && dirty ? (
          <Button
            variant="ghost"
            onClick={() => {
              setDraft(saved)
              setPassword(NO_PASSWORD_CHANGE)
            }}
          >
            {t('auto.components.serverFiles.profile.revert', 'Discard changes')}
          </Button>
        ) : null}
        <Button disabled={error !== null || saving || !dirty} onClick={() => void save()}>
          {t('auto.components.serverFiles.profile.save', 'Save')}
        </Button>
      </div>
    </>
  )

  return (
    <>
      <Tabs
        value={tab}
        onValueChange={(value) =>
          setTab(
            value === 'protected' || value === 'projects' || value === 'templates'
              ? value
              : 'connection'
          )
        }
      >
        <TabsList>
          <TabsTrigger value="connection">
            {t('auto.components.serverFiles.profile.tabConnection', 'Connection')}
          </TabsTrigger>
          <TabsTrigger value="protected">
            {t('auto.components.serverFiles.profile.tabProtected', 'Protected paths')}
          </TabsTrigger>
          <TabsTrigger value="projects">
            {t('auto.components.serverFiles.profile.tabProjects', 'Projects')}
          </TabsTrigger>
          <TabsTrigger value="templates">
            {t('auto.components.serverFiles.profile.tabTemplates', 'Commands')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="connection">
          <ServerProfileConnectionFields
            draft={draft}
            onChange={setDraft}
            password={password}
            onPasswordChange={setPassword}
            hasSavedPassword={profile?.hasSavedPassword ?? false}
            canSavePasswords={canSavePasswords}
          />
        </TabsContent>
        <TabsContent value="protected">
          <ProtectedPathsFields draft={draft} onChange={setDraft} />
        </TabsContent>
        <TabsContent value="projects">
          <ProjectsFields draft={draft} onChange={setDraft} />
        </TabsContent>
        <TabsContent value="templates">
          <TemplatesFields draft={draft} onChange={setDraft} />
        </TabsContent>
      </Tabs>
      {layout === 'dialog' ? (
        <DialogFooter className="items-center sm:justify-between">{footer}</DialogFooter>
      ) : (
        <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
          {footer}
        </div>
      )}
    </>
  )
}
