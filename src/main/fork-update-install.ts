import { app } from 'electron'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { spawnProcess } from '@orca/process-host'

// Why: the installed app is only moved once the staged copy is complete and its signature verifies,
// and every attempt stages to its own paths so an overlapping attempt cannot swap in a partial copy.
export const SWAP_SCRIPT = [
  'built=$1 installed=$2 staging=$3 previous=$4 executable=$5',
  'fail() { rm -rf "$staging"; echo "$1，目前安裝的 app 沒有被更動" >&2; exit 1; }',
  'ditto "$built" "$staging" || fail "複製新版失敗"',
  '[ -x "$staging/Contents/MacOS/$executable" ] || fail "新版缺少 Contents/MacOS/$executable"',
  'codesign --verify --deep --strict "$staging" || fail "新版簽章驗證失敗"',
  'mv "$installed" "$previous" || fail "無法移開目前的 app"',
  'if ! mv "$staging" "$installed"; then',
  '  mv "$previous" "$installed" || { echo "換上新版與還原都失敗：舊版在 $previous，新版在 $staging" >&2; exit 2; }',
  '  fail "換上新版失敗，已還原舊版"',
  'fi',
  'rm -rf "$previous" || true'
].join('\n')

let installStarted = false

/** True from the first install attempt until it fails; a successful one stays true through relaunch/quit. */
export function isForkInstallRunning(): boolean {
  return installStarted
}

/** Replaces the running app bundle with the fork's fresh local build, then relaunches into it. */
export function installForkBuild(repoRoot: string, onError: (message: string) => void): void {
  if (installStarted) {
    return
  }
  const builtApp = path.join(repoRoot, 'dist', 'mac-arm64', 'Orca.app')
  const exePath = app.getPath('exe')
  const installedApp = path.dirname(exePath).replace(/\/Contents\/.*$/, '')
  if (!existsSync(builtApp)) {
    onError(`找不到建置好的 app：${builtApp}`)
    return
  }
  if (!installedApp.endsWith('.app')) {
    onError(`無法判斷目前安裝的 app 位置：${installedApp}`)
    return
  }

  installStarted = true
  const attempt = `${process.pid}-${Date.now()}`
  let settled = false
  const fail = (message: string): void => {
    if (settled) {
      return
    }
    settled = true
    installStarted = false
    onError(message)
  }
  const child = spawnProcess({
    program: '/bin/bash',
    args: [
      '-c',
      SWAP_SCRIPT,
      'orca-fork-install',
      builtApp,
      installedApp,
      `${installedApp}.updating-${attempt}`,
      `${installedApp}.old-${attempt}`,
      path.basename(exePath)
    ]
  })
  let stderr = ''
  child.stderr.on('data', (chunk: Buffer) => {
    stderr += chunk.toString()
  })
  child.on('error', (error) => fail(`安裝失敗：${error.message}`))
  child.on('close', (code) => {
    if (code !== 0) {
      fail(`安裝失敗 (exit ${code})：${stderr.trim().slice(-300)}`)
      return
    }
    if (settled) {
      return
    }
    settled = true
    // Why: relaunch starts the new bundle only after this instance exits and frees the single-instance lock.
    app.relaunch()
    app.quit()
  })
}
