import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const root = mkdtempSync(path.join(os.tmpdir(), 'fork-update-'))
const electronApp = {
  getAppPath: () => path.join(root, 'app'),
  getPath: () => '/Applications/Orca.app/Contents/MacOS/Orca',
  getVersion: () => '1.0.0',
  relaunch: vi.fn(),
  quit: vi.fn()
}
const swapChild = Object.assign(new EventEmitter(), { stderr: new EventEmitter() })
const spawnProcess = vi.fn(() => swapChild)

vi.mock('electron', () => ({
  app: electronApp,
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() }
}))
vi.mock('@orca/process-host', () => ({ spawnProcess }))
vi.mock('./fork-official-release', () => ({ fetchLatestOfficialRelease: async () => 'v1.0.1' }))
vi.mock('./startup/main-process-state', () => ({ mainProcessState: { isQuitting: false } }))

const { checkForkUpdate, getForkUpdateStatus, installForkUpdate, syncAndBuild } =
  await import('./fork-update')
const { SWAP_SCRIPT } = await import('./fork-update-install')

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('installForkUpdate', () => {
  it('runs one swap however often install or sync is requested before the app quits', async () => {
    mkdirSync(path.join(root, 'app'))
    mkdirSync(path.join(root, 'dist', 'mac-arm64', 'Orca.app'), { recursive: true })
    writeFileSync(
      path.join(root, 'app', 'package.json'),
      JSON.stringify({ orcaForkSource: { repoRoot: root, baseTag: 'v1.0.0' } })
    )
    checkForkUpdate()
    await vi.waitFor(() => expect(getForkUpdateStatus().state).toBe('available'))

    expect(installForkUpdate()).toEqual({ accepted: true, deferred: true })
    expect(installForkUpdate()).toEqual({ accepted: true, deferred: true })
    syncAndBuild()
    expect(getForkUpdateStatus()).toMatchObject({ state: 'downloaded', installing: true })

    swapChild.emit('close', 0)
    installForkUpdate()
    syncAndBuild()

    expect(spawnProcess).toHaveBeenCalledTimes(1)
    expect(electronApp.relaunch).toHaveBeenCalledTimes(1)
    expect(electronApp.quit).toHaveBeenCalledTimes(1)
  })
})

function makeBundle(dir: string, signed: boolean): string {
  const bundle = path.join(dir, 'Orca.app')
  mkdirSync(path.join(bundle, 'Contents', 'MacOS'), { recursive: true })
  writeFileSync(
    path.join(bundle, 'Contents', 'Info.plist'),
    '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Orca</string><key>CFBundleIdentifier</key><string>test.orca.fork-swap</string></dict></plist>'
  )
  copyFileSync('/usr/bin/true', path.join(bundle, 'Contents', 'MacOS', 'Orca'))
  if (signed) {
    expect(spawnSync('codesign', ['--force', '-s', '-', bundle]).status).toBe(0)
  }
  return bundle
}

describe.runIf(process.platform === 'darwin')('SWAP_SCRIPT', () => {
  const runSwap = (built: string, applications: string): number | null =>
    spawnSync('/bin/bash', [
      '-c',
      SWAP_SCRIPT,
      'test',
      built,
      path.join(applications, 'Orca.app'),
      path.join(applications, 'Orca.app.updating-1'),
      path.join(applications, 'Orca.app.old-1'),
      'Orca'
    ]).status

  it.each([
    [
      'is missing its executable',
      (bundle: string) => rmSync(path.join(bundle, 'Contents', 'MacOS'), { recursive: true })
    ],
    [
      'has no code signature',
      (bundle: string) =>
        rmSync(path.join(bundle, 'Contents', '_CodeSignature'), { recursive: true })
    ]
  ])('leaves the installed app untouched when the staged copy %s', (_name, damage) => {
    const dir = mkdtempSync(path.join(root, 'swap-'))
    const built = makeBundle(path.join(dir, 'dist'), true)
    damage(built)
    const applications = path.join(dir, 'Applications')
    writeFileSync(path.join(makeBundle(applications, true), 'Contents', 'version'), 'old')

    expect(runSwap(built, applications)).not.toBe(0)
    expect(readdirSync(applications)).toEqual(['Orca.app'])
    expect(readFileSync(path.join(applications, 'Orca.app', 'Contents', 'version'), 'utf8')).toBe(
      'old'
    )
  })

  it('swaps in a complete signed copy and removes the old app', () => {
    const dir = mkdtempSync(path.join(root, 'swap-'))
    const built = makeBundle(path.join(dir, 'dist'), true)
    const applications = path.join(dir, 'Applications')
    makeBundle(applications, false)

    expect(runSwap(built, applications)).toBe(0)
    expect(readdirSync(applications)).toEqual(['Orca.app'])
    expect(
      spawnSync('codesign', ['--verify', '--deep', '--strict', path.join(applications, 'Orca.app')])
        .status
    ).toBe(0)
  })
})
