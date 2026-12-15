#!/usr/bin/env node
// Restarts the running Orca into the fresh local build in dist/mac-arm64.
//
//   node config/scripts/fork-maintenance/reinstall-local-build.mjs [--build]
//
// --build runs build-mac-local-arm64.mjs first, so the status bar goes straight from the build bar
// to "restarting". Like the official updater's ShipIt step, the installed bundle is only replaced
// after the old process has exited. The restart half runs as a one-shot launchd job because this
// usually runs inside an Orca terminal, and a quitting Orca ends every process its terminals
// started, detached ones included. When a bundle's signature changes (always for ad-hoc builds),
// its macOS permissions are reset so they prompt again instead of looking enabled. It logs to
// .git/orca-reinstall.log.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { gitCommonDir, markRestartDone, markRestarting } from './build-progress.mjs'
import { designatedRequirement } from './local-signing.mjs'

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..')
const INSTALLED_APP = '/Applications/Orca.app'
const INSTALLED_EXE = `${INSTALLED_APP}/Contents/MacOS/Orca`
const BUILT_APP = path.join(repoRoot, 'dist', 'mac-arm64', 'Orca.app')
const LOG_FILE = 'orca-reinstall.log'
const DETACHED_FLAG = '--detached-restart'
const JOB_LABEL = 'local.orca.reinstall'
// Why: Orca polls the progress file every 2 s, so quitting at once would hide the notice.
const NOTICE_MS = 5_000
const QUIT_HINT_MS = 15_000
const QUIT_TIMEOUT_MS = 10 * 60 * 1000
// Bundles with their own privacy grants; the other helpers count as the app.
const PRIVACY_BUNDLES = ['', 'Contents/Resources/Orca Computer Use.app']

const log = (message) => console.log(`[reinstall-local-build] ${message}`)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function fail(message) {
  console.error(`[reinstall-local-build] ${message}`)
  process.exit(1)
}

/** Matches the main process only; helpers live under Contents/Frameworks. */
function runningOrcaPid() {
  const ps = execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' })
  for (const line of ps.split('\n')) {
    const [pid, command] = line.trim().split(/\s+/, 2)
    if (command === INSTALLED_EXE) {
      return Number(pid)
    }
  }
  return null
}

const launchdDomain = () => `gui/${process.getuid()}`

const xml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Runs the restart half once under launchd, outside the Orca terminal this was started from. */
function submitRestartJob(oldPid, logPath) {
  try {
    // A job an earlier run left loaded would make bootstrap fail.
    execFileSync('launchctl', ['bootout', `${launchdDomain()}/${JOB_LABEL}`], { stdio: 'ignore' })
  } catch {
    // Nothing was loaded.
  }
  const jobDir = mkdtempSync(path.join(tmpdir(), 'orca-reinstall-'))
  const plistPath = path.join(jobDir, `${JOB_LABEL}.plist`)
  const args = [process.execPath, import.meta.filename, DETACHED_FLAG, String(oldPid), jobDir]
  writeFileSync(
    plistPath,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${JOB_LABEL}</string>
  <key>ProgramArguments</key>
  <array>${args.map((arg) => `<string>${xml(arg)}</string>`).join('')}</array>
  <key>WorkingDirectory</key><string>${xml(repoRoot)}</string>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>${xml(process.env.PATH ?? '/usr/bin:/bin:/usr/sbin:/sbin')}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><false/>
  <key>AbandonProcessGroup</key><true/>
  <key>StandardOutPath</key><string>${xml(logPath)}</string>
  <key>StandardErrorPath</key><string>${xml(logPath)}</string>
</dict>
</plist>
`
  )
  execFileSync('launchctl', ['bootstrap', launchdDomain(), plistPath])
}

/** Unloads the finished job and deletes its plist once this process has exited. */
function retireRestartJob(jobDir) {
  if (!jobDir) {
    return
  }
  const script = `sleep 1; rm -rf "$0"; launchctl bootout ${launchdDomain()}/${JOB_LABEL}`
  spawn('/bin/sh', ['-c', script, jobDir], { detached: true, stdio: 'ignore' }).unref()
}

function bundleIdOf(bundlePath) {
  const result = spawnSync(
    'plutil',
    ['-extract', 'CFBundleIdentifier', 'raw', path.join(bundlePath, 'Contents', 'Info.plist')],
    { encoding: 'utf8' }
  )
  return result.status === 0 ? result.stdout.trim() : null
}

function privacyIdentities(appPath) {
  return PRIVACY_BUNDLES.map((relative) => {
    const bundle = path.join(appPath, relative)
    return { bundleId: bundleIdOf(bundle), requirement: designatedRequirement(bundle) }
  })
}

/** Grants recorded for the old signature still look enabled but fail, and suppress the prompt. */
function resetStalePrivacyGrants(before, after) {
  after.forEach(({ bundleId, requirement }, index) => {
    if (!bundleId || requirement === before[index].requirement) {
      return
    }
    const reset = spawnSync('tccutil', ['reset', 'All', bundleId], { encoding: 'utf8' })
    log(
      reset.status === 0
        ? `signature changed; reset macOS permissions of ${bundleId} so they prompt again`
        : `tccutil reset All ${bundleId} failed: ${reset.stderr.trim()}`
    )
  })
}

function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/** Moves rather than copies so dist/ keeps no ~700 MB duplicate of the installed bundle. */
function stageBuiltApp(staging) {
  try {
    renameSync(BUILT_APP, staging)
  } catch (error) {
    if (error.code !== 'EXDEV') {
      throw error
    }
    execFileSync('ditto', [BUILT_APP, staging])
    rmSync(BUILT_APP, { recursive: true, force: true })
  }
}

/** Stage the full bundle first so a failed move never leaves /Applications without Orca. */
function swapInstalledApp() {
  const staging = `${INSTALLED_APP}.updating`
  const previous = `${INSTALLED_APP}.old`
  rmSync(staging, { recursive: true, force: true })
  rmSync(previous, { recursive: true, force: true })
  stageBuiltApp(staging)
  renameSync(INSTALLED_APP, previous)
  try {
    renameSync(staging, INSTALLED_APP)
  } catch (error) {
    renameSync(previous, INSTALLED_APP)
    throw error
  }
  rmSync(previous, { recursive: true, force: true })
}

async function restart(oldPid) {
  const gitDir = gitCommonDir(repoRoot)
  markRestarting(gitDir, process.pid)
  log(
    `${new Date().toISOString()} notice shown; quitting Orca (pid ${oldPid}) in ${NOTICE_MS / 1000}s`
  )
  await sleep(NOTICE_MS)
  const bundleId = bundleIdOf(INSTALLED_APP)
  // Why not wait on osascript: a quit-confirmation dialog would block it, and the exit is what counts.
  spawn('osascript', ['-e', `tell application id "${bundleId}" to quit`], { stdio: 'ignore' })

  const quitAt = Date.now()
  let hinted = false
  while (isAlive(oldPid)) {
    const waited = Date.now() - quitAt
    if (waited > QUIT_TIMEOUT_MS) {
      throw new Error('Orca never exited; the installed app was left untouched.')
    }
    if (!hinted && waited > QUIT_HINT_MS) {
      hinted = true
      log('Orca is still running: confirm its quit dialog, or right-click the Dock icon → Quit.')
    }
    await sleep(500)
  }
  log(`${new Date().toISOString()} Orca exited; installing the new build`)
  markRestartDone(gitDir)
  const oldIdentities = privacyIdentities(INSTALLED_APP)
  const newIdentities = privacyIdentities(BUILT_APP)
  swapInstalledApp()
  resetStalePrivacyGrants(oldIdentities, newIdentities)
  execFileSync('open', [INSTALLED_APP])
  log(`${new Date().toISOString()} done`)
}

function start() {
  if (process.platform !== 'darwin') {
    fail('Only for macOS.')
  }
  if (process.argv.includes('--build')) {
    execFileSync(process.execPath, [path.join(import.meta.dirname, 'build-mac-local-arm64.mjs')], {
      cwd: repoRoot,
      stdio: 'inherit'
    })
  }
  if (!existsSync(path.join(BUILT_APP, 'Contents', 'MacOS', 'Orca'))) {
    fail(`No build at ${BUILT_APP}; run with --build.`)
  }
  // Why stop instead of installing: a missed process match once swapped the bundle under a live app.
  const oldPid = runningOrcaPid()
  if (!oldPid) {
    fail(`Orca is not running from ${INSTALLED_APP}; nothing was changed.`)
  }
  const logPath = path.join(gitCommonDir(repoRoot), LOG_FILE)
  submitRestartJob(oldPid, logPath)
  log(`Restarting Orca (pid ${oldPid}) through launchd; log: ${logPath}`)
}

const detachedIndex = process.argv.indexOf(DETACHED_FLAG)
if (detachedIndex === -1) {
  start()
} else {
  const jobDir = process.argv[detachedIndex + 2]
  restart(Number(process.argv[detachedIndex + 1])).then(
    () => retireRestartJob(jobDir),
    (error) => {
      log(`failed: ${error instanceof Error ? error.message : String(error)}`)
      retireRestartJob(jobDir)
      process.exitCode = 1
    }
  )
}
