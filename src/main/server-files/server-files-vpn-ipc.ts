import { dialog, powerMonitor, type OpenDialogOptions } from 'electron'
import { randomUUID } from 'node:crypto'
import { access, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { VpnState } from '../../shared/server-files-vpn-types'
import { fail, failVpn } from './server-files-errors'
import { publishToServerFilesHost, serverFilesHostWindow } from './server-files-host-window'
import { handleServerFiles as handle } from './server-files-ipc-handle'
import { readServerProfiles, serverFilesDirectory } from './server-files-profile-store'
import { NoArgsSchema } from './server-files-schemas'
import { buildVpnConfig, vpnProfileRemote } from './server-files-vpn-config'
import {
  checkVpnConfig,
  OPENVPN_CANDIDATES,
  runVpnHelperAsAdmin,
  VPN_PID_FILE
} from './server-files-vpn-helper-script'
import { VpnManagement } from './server-files-vpn-management'
import { resolveVpnEntries, vpnRoutes } from './server-files-vpn-routes'
import {
  loadVpnProfile,
  readVpnFile,
  removeVpnProfile,
  saveVpnProfile,
  updateVpnFile,
  VpnSettingsSchema
} from './server-files-vpn-store'

const MAX_PROFILE_BYTES = 256 * 1024

// The renderer words the macOS password prompt, so it reads in the user's language.
const AdminPromptSchema = lazyZodSchema(() => z.object({ prompt: z.string().min(1).max(300) }))

const management = new VpnManagement((status) =>
  publishToServerFilesHost('serverFiles:vpnStatus', status)
)
let starting = false
let wakeListenerAdded = false

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

async function findOpenvpn(): Promise<string | null> {
  for (const candidate of OPENVPN_CANDIDATES) {
    if (await exists(candidate)) {
      return candidate
    }
  }
  return null
}

function assertSupported(): void {
  if (process.platform !== 'darwin') {
    failVpn('unsupported-platform', 'The VPN is only available on macOS for now')
  }
}

function sameRoutes(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((ip, i) => ip === b[i])
}

async function buildState(): Promise<VpnState> {
  const supported = process.platform === 'darwin'
  if (supported && !starting) {
    await management.attach()
  }
  const file = await readVpnFile()
  const entries = supported
    ? await resolveVpnEntries(file.settings, await readServerProfiles())
    : []
  const active = management.attached() ? file.active : null
  const { mode, blockIpv6 } = file.settings
  return {
    platformSupported: supported,
    openvpnPath: supported ? await findOpenvpn() : null,
    profile: file.profile,
    settings: file.settings,
    entries,
    active,
    stale:
      active !== null &&
      (active.mode !== mode ||
        active.blockIpv6 !== blockIpv6 ||
        (mode === 'split' && !sameRoutes(active.routes, vpnRoutes(entries)))),
    status: management.current()
  }
}

async function importProfile(): Promise<VpnState> {
  assertSupported()
  const connectProfiles = join(homedir(), 'Library', 'Application Support', 'OpenVPN Connect')
  const options: OpenDialogOptions = {
    properties: ['openFile'],
    filters: [{ name: 'OpenVPN', extensions: ['ovpn', 'conf'] }],
    ...((await exists(connectProfiles)) ? { defaultPath: join(connectProfiles, 'profiles') } : {})
  }
  const win = serverFilesHostWindow()
  const picked = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options)
  const path = picked.filePaths[0]
  if (picked.canceled || !path) {
    return buildState()
  }
  if ((await stat(path)).size > MAX_PROFILE_BYTES) {
    failVpn('profile-unsupported', 'This file is too large to be an OpenVPN profile')
  }
  const profile = await readFile(path, 'utf-8')
  const remote =
    vpnProfileRemote(profile) ??
    failVpn('profile-unsupported', 'This file is not an OpenVPN client profile')
  const refused = await checkVpnConfig(buildVpnConfig(profile, 'split', [], { blockIpv6: true }))
  if (refused) {
    failVpn('profile-unsupported', 'The profile uses an option Orca does not run', refused)
  }
  await saveVpnProfile(profile, remote)
  return buildState()
}

/** Also applies a changed list: the helper replaces a running tunnel with the new config. */
async function connect(prompt: string): Promise<VpnState> {
  assertSupported()
  if (starting) {
    fail('invalid', 'The VPN is already starting')
  }
  if (!(await findOpenvpn())) {
    failVpn('openvpn-missing', 'openvpn is not installed')
  }
  const [file, profile] = await Promise.all([readVpnFile(), loadVpnProfile()])
  const { mode, blockIpv6 } = file.settings
  const routes = vpnRoutes(await resolveVpnEntries(file.settings, await readServerProfiles()))
  if (mode === 'split' && routes.length === 0) {
    failVpn('no-routes', 'Nothing is set to go through the VPN')
  }
  const config = buildVpnConfig(profile, mode, routes, { blockIpv6 })
  const refused = await checkVpnConfig(config)
  if (refused) {
    failVpn('profile-unsupported', 'The profile uses an option Orca does not run', refused)
  }

  // Private folder: the helper copies the file as root, and it is deleted right after.
  const runDir = join(serverFilesDirectory(), 'server-files-vpn-run')
  const configPath = join(runDir, `${randomUUID()}.ovpn`)
  starting = true
  management.beginStart()
  try {
    await mkdir(runDir, { recursive: true, mode: 0o700 })
    await writeFile(configPath, config, { mode: 0o600 })
    const result = await runVpnHelperAsAdmin(['start', configPath, userInfo().username], prompt)
    if (!result.ok) {
      management.abortStart(null)
      if (result.cancelled) {
        fail('cancelled', 'The password prompt was cancelled')
      }
      failVpn(
        result.message === 'openvpn-missing' ? 'openvpn-missing' : 'start-failed',
        'OpenVPN did not start',
        result.message
      )
    }
    await updateVpnFile({ active: { mode, routes, blockIpv6 } })
    if (!(await management.reattach())) {
      management.abortStart(null)
    }
  } finally {
    starting = false
    await rm(configPath, { force: true })
  }
  return buildState()
}

async function disconnect(prompt: string): Promise<VpnState> {
  assertSupported()
  await management.attach()
  if (management.signal('SIGTERM')) {
    await management.waitDetached(5000)
  } else if (await exists(VPN_PID_FILE)) {
    // No management socket to ask, but OpenVPN's pid file says it may still run.
    const result = await runVpnHelperAsAdmin(['stop'], prompt)
    if (!result.ok && !result.cancelled) {
      failVpn('start-failed', 'OpenVPN could not be stopped', result.message)
    }
  }
  await updateVpnFile({ active: null })
  return buildState()
}

export function registerServerFilesVpnHandlers(): void {
  handle('serverFiles:vpnState', NoArgsSchema, buildState)
  handle('serverFiles:vpnSaveSettings', VpnSettingsSchema, async (settings) => {
    await updateVpnFile({ settings })
    return buildState()
  })
  // Lets the settings dialog show addresses before anything is saved.
  handle('serverFiles:vpnPreview', VpnSettingsSchema, async (settings) =>
    resolveVpnEntries(settings, await readServerProfiles())
  )
  handle('serverFiles:vpnImportProfile', NoArgsSchema, importProfile)
  handle('serverFiles:vpnRemoveProfile', NoArgsSchema, async () => {
    await removeVpnProfile()
    return buildState()
  })
  handle('serverFiles:vpnConnect', AdminPromptSchema, ({ prompt }) => connect(prompt))
  handle('serverFiles:vpnDisconnect', AdminPromptSchema, ({ prompt }) => disconnect(prompt))
  if (process.platform === 'darwin' && !wakeListenerAdded) {
    wakeListenerAdded = true
    // After sleep the server has often dropped the session; reconnect now, not at ping-restart.
    powerMonitor.on('resume', () => {
      if (management.current().phase !== 'disconnected') {
        management.signal('SIGUSR1')
      }
    })
    void management.attach()
  }
}
