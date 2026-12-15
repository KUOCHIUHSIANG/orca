#!/usr/bin/env node
// Builds an arm64-only Orca.app into dist/mac-arm64 for local use on Apple Silicon.
//
//   node config/scripts/fork-maintenance/build-mac-local-arm64.mjs
//
// Differs from `pnpm build:mac` in three ways:
// - native Swift helpers build single-arch (arm64 only);
// - packages only `--mac zip --arm64` (no DMG, no x64 slice, no install:release needed);
// - reuses node_modules/electron/dist instead of re-downloading Electron from GitHub.
// Only the two newest build zips stay in dist/ (the installed build and the one before it).
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { getLocalBuildIdentity } from './build-mac-local.mjs'
import {
  BUILD_TIMING_PREFIX,
  createProgressReporter,
  gitCommonDir,
  STARTED_AT_ENV
} from './build-progress.mjs'
import { pruneOldBuildZips } from './build-zip-retention.mjs'
import { hasLocalSigningIdentity, LOCAL_SIGNING_IDENTITY } from './local-signing.mjs'

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..')

if (process.platform !== 'darwin' || process.arch !== 'arm64') {
  console.error('[build-mac-local-arm64] Only for Apple Silicon Macs.')
  process.exit(1)
}

// Why: Orca's sync button passes the app's launch-time PATH, which misses a later rustup install.
const cargoBin = path.join(process.env.CARGO_HOME ?? path.join(homedir(), '.cargo'), 'bin')
if (existsSync(cargoBin) && !process.env.PATH?.split(path.delimiter).includes(cargoBin)) {
  process.env.PATH = `${cargoBin}${path.delimiter}${process.env.PATH ?? ''}`
}
// Why: since v1.4.299 electron-builder requires cargo for orca-terminal-host; fail before the long steps.
if (spawnSync('cargo', ['--version'], { stdio: 'ignore' }).status !== 0) {
  console.error(
    '[build-mac-local-arm64] cargo not found. Install Rust: https://rustup.rs (--profile minimal).'
  )
  process.exit(1)
}

// Why read build:desktop instead of copying it: upstream reshapes it between releases (v1.4.226
// replaced build:relay with build:wsl-guest).
const packageScripts = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')).scripts

const scriptName = (step) => /^pnpm run ([\w:-]+)$/.exec(step)?.[1]
const splitSteps = (command) => command.split('&&').map((part) => part.trim())

/** Inlines scripts that only chain `pnpm run` steps, so the status bar times each build step.
 *  Why not inline everything: leaf commands such as `tsc` resolve only through `pnpm run`'s PATH. */
function expandSteps(command) {
  return splitSteps(command).flatMap((step) => {
    const body = packageScripts[scriptName(step)]
    return body && splitSteps(body).every(scriptName) ? expandSteps(body) : [step]
  })
}

// Why every build:*-macos script instead of build:mac's steps: v1.4.256 moved their scripts and
// v1.4.286 hid them behind build:native (adding menu-bar), so build:mac no longer lists them.
// The helpers that build universal binaries take --single-arch; computer and menu-bar ignore it.
const nativeMacSteps = Object.entries(packageScripts)
  .filter(([name]) => /^build:[\w-]+-macos$/.test(name))
  .map(([, body]) => `${body} --single-arch`)

const steps = [
  // Why: build:mobile-web resolves React Native/Expo from mobile/'s own install; without that bundle
  // the desktop never advertises mobileWeb.bundle.v1 and Orca Mobile keeps asking to update it.
  'pnpm --dir mobile install --frozen-lockfile',
  ...expandSteps(packageScripts['build:desktop']),
  ...nativeMacSteps,
  'pnpm run ensure:electron-runtime'
]
const PACKAGE_STEP = 'electron-builder'
// First-run guesses for the status bar's "time left"; measured durations replace them afterwards.
const STEP_DEFAULT_MS = {
  'pnpm run typecheck': 90_000,
  'pnpm run build:cli': 40_000,
  'pnpm run build:electron-vite': 240_000,
  'pnpm run build:web-from-renderer': 60_000,
  [PACKAGE_STEP]: 150_000
}
// Set only when the sync script runs this build, i.e. after an upstream update.
const sharedStartedAt = Number(process.env[STARTED_AT_ENV])
const timingPrefix =
  sharedStartedAt > 0 ? BUILD_TIMING_PREFIX.afterSync : BUILD_TIMING_PREFIX.standalone
const progress = createProgressReporter({
  gitDir: gitCommonDir(repoRoot),
  phase: 'build',
  steps: [...steps, PACKAGE_STEP].map((step) => ({
    key: `${timingPrefix}${step}`,
    defaultMs: STEP_DEFAULT_MS[step] ?? 20_000
  })),
  startedAt: sharedStartedAt > 0 ? sharedStartedAt : Date.now(),
  totalKey: `${timingPrefix}total`
})

function fail(message) {
  progress.finish('failed')
  console.error(`\n[build-mac-local-arm64] ${message}`)
  process.exit(1)
}

function run(command, args, env = process.env) {
  console.log(`\n$ ${command} ${args.join(' ')}`)
  try {
    execFileSync(command, args, { cwd: repoRoot, stdio: 'inherit', env })
  } catch (error) {
    // Why: Orca's update card shows only the stderr tail; an uncaught stack trace hides the failed step.
    fail(`${command} ${args.join(' ')} failed (exit ${error.status ?? error.signal}).`)
  }
}

for (const step of steps) {
  progress.step(`${timingPrefix}${step}`)
  const [command, ...args] = step.split(/\s+/)
  run(command, args)
}

const electronDist = path.join(repoRoot, 'node_modules', 'electron', 'dist')
const bundledElectron = readFileSync(path.join(electronDist, 'version'), 'utf8').trim()
const requiredElectron = JSON.parse(
  readFileSync(path.join(repoRoot, 'node_modules', 'electron', 'package.json'), 'utf8')
).version
if (bundledElectron !== requiredElectron) {
  fail(
    `node_modules/electron/dist is ${bundledElectron}, expected ${requiredElectron}. Run pnpm install.`
  )
}

// pnpm can leave Electron's unpacked dist read-only; electron-builder copies those modes into
// the app and then fails writing a helper's Info.plist (EACCES).
for (const entry of readdirSync(electronDist, { recursive: true, withFileTypes: true })) {
  const entryPath = path.join(entry.parentPath, entry.name)
  if (!entry.isSymbolicLink()) {
    chmodSync(entryPath, lstatSync(entryPath).mode | 0o200)
  }
}

const identity = getLocalBuildIdentity()
const git = (...gitArgs) => execFileSync('git', gitArgs, { cwd: repoRoot, encoding: 'utf8' }).trim()
const forkSource = {
  repoRoot,
  branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
  baseTag: git('describe', '--tags', '--abbrev=0', '--match', 'v*', '--exclude', '*-*', 'HEAD'),
  upstreamRemote: 'upstream',
  forkRemote: 'origin'
}
console.log(`\n[build-mac-local-arm64] version ${identity.version}, base ${forkSource.baseTag}`)
// Why: an ad-hoc signature changes every build, so macOS privacy grants silently stop applying.
const signingIdentity = hasLocalSigningIdentity() ? LOCAL_SIGNING_IDENTITY : null
if (!signingIdentity) {
  console.warn(
    '[build-mac-local-arm64] No local signing identity: this build is ad-hoc signed and macOS permissions reset on install. Run once: node config/scripts/fork-maintenance/local-signing.mjs'
  )
}
progress.step(`${timingPrefix}${PACKAGE_STEP}`)
run(
  'pnpm',
  [
    'exec',
    'electron-builder',
    '--config',
    'config/scripts/fork-maintenance/electron-builder-local-arm64.config.cjs',
    '--mac',
    'zip',
    '--arm64',
    '--publish',
    'never',
    `-c.electronDist=${electronDist}`,
    ...Object.entries(forkSource).map(
      ([key, value]) => `-c.extraMetadata.orcaForkSource.${key}=${value}`
    )
  ],
  {
    ...process.env,
    ORCA_BUILD_COMMIT: identity.commit,
    ORCA_LOCAL_BUILD_VERSION: identity.version,
    // Also read by the afterPack hooks that sign nested helpers before the app is sealed.
    ...(signingIdentity ? { CSC_NAME: signingIdentity } : {})
  }
)
progress.finish('done')
// Why two: the installed build plus the one before it, so a bad build can be swapped back without rebuilding.
const removedZips = pruneOldBuildZips(path.join(repoRoot, 'dist'), 2)
if (removedZips.length > 0) {
  console.log(`\n[build-mac-local-arm64] Removed older build zips: ${removedZips.join(', ')}`)
}
console.log(
  '\n[build-mac-local-arm64] Done: dist/mac-arm64/Orca.app, dist/latest-mac.yml (+ zip for in-app install)'
)
