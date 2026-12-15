#!/usr/bin/env node
// One-time setup of a self-signed code-signing identity for local Orca builds.
//
//   node config/scripts/fork-maintenance/local-signing.mjs
//
// Ad-hoc builds get a designated requirement of `cdhash H"…"`, which changes on every build, so
// macOS keeps showing old privacy grants as enabled while the new build fails them. Signing with
// one fixed certificate makes it `identifier … and certificate leaf = H"…"`, which every rebuild
// satisfies. electron-builder only uses trusted identities, so this also trusts the certificate
// for code signing (macOS asks for the login password once).
import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'

export const LOCAL_SIGNING_IDENTITY = 'Orca Local Signing'
const LOGIN_KEYCHAIN = path.join(homedir(), 'Library', 'Keychains', 'login.keychain-db')
const CERT_DAYS = 20 * 365

const log = (message) => console.log(`[local-signing] ${message}`)

export function hasLocalSigningIdentity() {
  const result = spawnSync('security', ['find-identity', '-v', '-p', 'codesigning'], {
    encoding: 'utf8'
  })
  return result.status === 0 && result.stdout.includes(`"${LOCAL_SIGNING_IDENTITY}"`)
}

/** `codesign -d -r-` output; null when the bundle is missing or unsigned. */
export function designatedRequirement(bundlePath) {
  const result = spawnSync('codesign', ['-d', '-r-', bundlePath], { encoding: 'utf8' })
  return /designated => (.+)/.exec(`${result.stdout}\n${result.stderr}`)?.[1]?.trim() ?? null
}

function certificatePem() {
  const result = spawnSync(
    'security',
    ['find-certificate', '-c', LOCAL_SIGNING_IDENTITY, '-p', LOGIN_KEYCHAIN],
    { encoding: 'utf8' }
  )
  return result.status === 0 ? result.stdout : null
}

function createIdentity(dir) {
  const config = path.join(dir, 'cert.cnf')
  const key = path.join(dir, 'key.pem')
  const cert = path.join(dir, 'cert.pem')
  const p12 = path.join(dir, 'identity.p12')
  writeFileSync(
    config,
    `[req]
distinguished_name=dn
x509_extensions=ext
prompt=no
[dn]
CN=${LOCAL_SIGNING_IDENTITY}
[ext]
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
extendedKeyUsage=critical,codeSigning
subjectKeyIdentifier=hash
`
  )
  // Why /usr/bin/openssl: Homebrew OpenSSL 3+ writes PKCS#12 files `security import` rejects.
  execFileSync('/usr/bin/openssl', [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    key,
    '-out',
    cert,
    '-days',
    String(CERT_DAYS),
    '-config',
    config
  ])
  const password = randomBytes(16).toString('hex')
  execFileSync('/usr/bin/openssl', [
    'pkcs12',
    '-export',
    '-inkey',
    key,
    '-in',
    cert,
    '-out',
    p12,
    '-name',
    LOCAL_SIGNING_IDENTITY,
    '-passout',
    `pass:${password}`
  ])
  // -T lets codesign use the key without a keychain prompt for every signed file.
  execFileSync('security', [
    'import',
    p12,
    '-k',
    LOGIN_KEYCHAIN,
    '-P',
    password,
    '-T',
    '/usr/bin/codesign'
  ])
}

function setup() {
  if (process.platform !== 'darwin') {
    throw new Error('Only for macOS.')
  }
  if (hasLocalSigningIdentity()) {
    log(`"${LOCAL_SIGNING_IDENTITY}" is already set up.`)
    return
  }
  const dir = mkdtempSync(path.join(tmpdir(), 'orca-local-signing-'))
  try {
    if (!certificatePem()) {
      log(`Creating "${LOCAL_SIGNING_IDENTITY}" in the login keychain`)
      createIdentity(dir)
    }
    const pem = certificatePem()
    if (!pem) {
      throw new Error('The certificate is missing from the login keychain after import.')
    }
    const certPath = path.join(dir, 'trusted.pem')
    writeFileSync(certPath, pem)
    log('Trusting it for code signing only; macOS asks for your login password')
    execFileSync(
      'security',
      ['add-trusted-cert', '-r', 'trustRoot', '-p', 'codeSign', '-k', LOGIN_KEYCHAIN, certPath],
      { stdio: 'inherit' }
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  if (!hasLocalSigningIdentity()) {
    throw new Error(`"${LOCAL_SIGNING_IDENTITY}" is still not a valid code-signing identity.`)
  }
  log('Done. The next local build is signed with it.')
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  try {
    setup()
  } catch (error) {
    console.error(`[local-signing] ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}
