import { defineFixture } from '../../component-fixtures/component-fixture'
import type { ServerProfileSummary } from '../../../../shared/server-files-types'
import { ServerFilesPromptsProvider } from './ServerFilesPrompts'
import { useServerFilesStore } from './server-files-store'
import { useServerVpnStore } from './server-files-vpn-store'
import { ServerListPanel } from './ServerListPanel'
import { ServerProfileOverview } from './ServerProfileOverview'

const shop: ServerProfileSummary = {
  id: 'shop',
  label: 'client-shop',
  endpoint: { kind: 'manual', host: '203.0.113.40', port: 22, username: 'deploy' },
  auth: 'key',
  identityFile: '/Users/me/.ssh/id_rsa_work',
  startPath: '/var/www/myshop',
  downloadDir: '',
  protectedPaths: ['/var/www/myshop'],
  projects: [],
  commandTemplates: [],
  hasSavedPassword: false
}

const water: ServerProfileSummary = {
  ...shop,
  id: 'water',
  label: 'web-server-water',
  endpoint: { kind: 'manual', host: '198.51.100.35', port: 22, username: 'deploy' }
}

export const settings = defineFixture({
  width: 1200,
  setup: () => {
    Reflect.set(window.api, 'serverFiles', {
      canSavePasswords: async () => ({ ok: true, value: true }),
      localDefaults: async () => ({ ok: true, value: { downloadsDir: '', userName: 'me' } }),
      vpnState: () => new Promise(() => {}),
      onVpnStatus: () => () => {}
    })
    useServerVpnStore.setState({ state: null, busy: false })
    useServerFilesStore.setState({
      profiles: [shop, water],
      selectedServerId: 'shop',
      sessions: {}
    })
  },
  render: () => (
    <ServerFilesPromptsProvider>
      <div className="flex h-[720px] border border-border">
        <ServerListPanel onSelect={() => {}} onAdd={() => {}} />
        <ServerProfileOverview
          profile={shop}
          onConnect={() => {}}
          onCopy={() => {}}
          onSaved={() => {}}
          onDeleted={() => {}}
        />
      </div>
    </ServerFilesPromptsProvider>
  )
})
