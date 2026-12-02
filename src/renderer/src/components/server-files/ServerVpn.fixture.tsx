import { defineFixture } from '../../component-fixtures/component-fixture'
import type { ServerProfileSummary } from '../../../../shared/server-files-types'
import type { VpnState } from '../../../../shared/server-files-vpn-types'
import { ServerFilesPromptsProvider } from './ServerFilesPrompts'
import { useServerFilesStore } from './server-files-store'
import { useServerVpnStore } from './server-files-vpn-store'
import { ServerListPanel } from './ServerListPanel'
import { ServerVpnDialog } from './ServerVpnDialog'
import { ServerVpnGateDialog } from './ServerVpnGateDialog'

const NOW = Date.UTC(2026, 11, 1, 8, 0)

function server(id: string, label: string, host: string): ServerProfileSummary {
  return {
    id,
    label,
    endpoint: { kind: 'manual', host, port: 22, username: 'deploy' },
    auth: 'auto',
    identityFile: '',
    startPath: '',
    downloadDir: '',
    protectedPaths: [],
    projects: [],
    commandTemplates: [],
    hasSavedPassword: false
  }
}

const servers = [
  server('client', 'client-shop', '203.0.113.40'),
  server('water', 'web-server-water', '198.51.100.35')
]

const connected: VpnState = {
  platformSupported: true,
  openvpnPath: '/opt/homebrew/sbin/openvpn',
  profile: { remote: '203.0.113.10:1194', importedAt: NOW },
  settings: {
    mode: 'split',
    serverIds: ['client'],
    destinations: [
      { id: 'db', host: '198.51.100.26', label: 'Company DB copy' },
      { id: 'admin', host: 'admin.example.com', label: 'Client admin site' },
      { id: 'old', host: 'old-host.example.invalid', label: '' }
    ],
    blockIpv6: true
  },
  entries: [
    {
      id: 'client',
      source: 'server',
      label: 'client-shop',
      host: '203.0.113.40',
      ips: ['203.0.113.40'],
      problem: null,
      ipv6: false
    },
    {
      id: 'db',
      source: 'destination',
      label: 'Company DB copy',
      host: '198.51.100.26',
      ips: ['198.51.100.26'],
      problem: null,
      ipv6: false
    },
    {
      id: 'admin',
      source: 'destination',
      label: 'Client admin site',
      host: 'admin.example.com',
      ips: ['198.51.100.80', '198.51.100.81'],
      problem: null,
      ipv6: true
    },
    {
      id: 'old',
      source: 'destination',
      label: '',
      host: 'old-host.example.invalid',
      ips: [],
      problem: 'unresolved',
      ipv6: false
    }
  ],
  active: {
    mode: 'split',
    routes: ['198.51.100.26', '198.51.100.80', '198.51.100.81', '203.0.113.40'],
    blockIpv6: true
  },
  stale: false,
  status: { phase: 'connected', tunnelIp: '10.8.0.3', log: [], error: null }
}

function setUp(state: VpnState): void {
  Reflect.set(window.api, 'serverFiles', {
    vpnState: async () => ({ ok: true, value: state }),
    vpnPreview: async () => ({ ok: true, value: state.entries }),
    onVpnStatus: () => () => {}
  })
  useServerFilesStore.setState({ profiles: servers, selectedServerId: 'client', sessions: {} })
  useServerVpnStore.setState({ state, busy: false })
}

function listPanel(): React.JSX.Element {
  return (
    <ServerFilesPromptsProvider>
      <div className="flex h-[360px] border border-border">
        <ServerListPanel onSelect={() => {}} onAdd={() => {}} />
      </div>
    </ServerFilesPromptsProvider>
  )
}

export const panel = defineFixture({
  width: 260,
  setup: () => setUp(connected),
  render: listPanel
})

export const panelStale = defineFixture({
  width: 260,
  setup: () => setUp({ ...connected, stale: true }),
  render: listPanel
})

export const panelFailed = defineFixture({
  width: 260,
  setup: () =>
    setUp({
      ...connected,
      active: null,
      status: {
        phase: 'disconnected',
        tunnelIp: null,
        log: ['TLS Error: TLS key negotiation failed to occur within 60 seconds'],
        error: 'TLS Error: TLS key negotiation failed to occur within 60 seconds'
      }
    }),
  render: listPanel
})

export const settings = defineFixture({
  width: 900,
  setup: () =>
    setUp({
      ...connected,
      status: {
        ...connected.status,
        log: [
          'TCP/UDP: Preserving recently used remote address: [AF_INET]203.0.113.10:1194',
          'Peer Connection Initiated with [AF_INET]203.0.113.10:1194',
          'Initialization Sequence Completed'
        ]
      }
    }),
  render: () => (
    <ServerFilesPromptsProvider>
      <ServerVpnDialog open onOpenChange={() => {}} />
    </ServerFilesPromptsProvider>
  )
})

export const settingsIpv6Allowed = defineFixture({
  width: 900,
  setup: () => setUp({ ...connected, settings: { ...connected.settings, blockIpv6: false } }),
  render: () => (
    <ServerFilesPromptsProvider>
      <ServerVpnDialog open onOpenChange={() => {}} />
    </ServerFilesPromptsProvider>
  )
})

export const gateOff = defineFixture({
  width: 700,
  render: () => (
    <ServerVpnGateDialog
      request={{ serverLabel: 'client-shop', reason: 'vpn-off' }}
      onSettle={() => {}}
    />
  )
})

export const gateNotApplied = defineFixture({
  width: 700,
  render: () => (
    <ServerVpnGateDialog
      request={{ serverLabel: 'client-shop', reason: 'not-applied' }}
      onSettle={() => {}}
    />
  )
})
