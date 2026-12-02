import { mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { writeCredentialFileAtomic } from '../credentials/integration-credential-file'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { getSecretStore } from '../../shared/secure-storage/secret-store'
import { failVpn } from './server-files-errors'
import { canSealServerPasswords } from './server-files-password-store'
import { serverFilesDirectory } from './server-files-profile-store'
import { ServerIdSchema } from './server-files-schemas'

const VpnModeSchema = lazyZodSchema(() => z.enum(['split', 'full']))

// An IPv4 address or a domain name; never a leading "-" or anything a shell would read.
const VpnHostSchema = lazyZodSchema(() =>
  z
    .string()
    .max(253)
    .regex(/^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/)
)

export const VpnSettingsSchema = lazyZodSchema(() =>
  z.object({
    mode: VpnModeSchema,
    serverIds: z.array(ServerIdSchema).max(200),
    destinations: z
      .array(
        z.object({
          id: ServerIdSchema,
          host: VpnHostSchema,
          label: z.string().max(200)
        })
      )
      .max(200),
    // Absent in files saved before the option existed.
    blockIpv6: z.boolean().default(true)
  })
)

const VpnFileSchema = lazyZodSchema(() =>
  z.object({
    version: z.literal(1),
    settings: VpnSettingsSchema,
    profile: z.object({ remote: z.string(), importedAt: z.number() }).nullable(),
    /** What the running tunnel was started with, to tell when the list has moved on. */
    active: z
      .object({
        mode: VpnModeSchema,
        routes: z.array(z.string()),
        // A tunnel started before the option existed did not block IPv6.
        blockIpv6: z.boolean().default(false)
      })
      .nullable()
  })
)

export type VpnFile = z.infer<typeof VpnFileSchema>

const EMPTY_FILE: VpnFile = {
  version: 1,
  settings: { mode: 'split', serverIds: [], destinations: [], blockIpv6: true },
  profile: null,
  active: null
}

let cachedFile: VpnFile | null = null

function settingsPath(): string {
  return join(serverFilesDirectory(), 'server-files-vpn.json')
}

function profilePath(): string {
  return join(serverFilesDirectory(), 'server-files-vpn-profile.enc')
}

export async function readVpnFile(): Promise<VpnFile> {
  if (cachedFile) {
    return cachedFile
  }
  try {
    const parsed = VpnFileSchema.safeParse(JSON.parse(await readFile(settingsPath(), 'utf-8')))
    cachedFile = parsed.success ? parsed.data : EMPTY_FILE
  } catch {
    // A missing or unreadable file reads as a VPN that was never set up.
    cachedFile = EMPTY_FILE
  }
  return cachedFile
}

export async function updateVpnFile(patch: Partial<Omit<VpnFile, 'version'>>): Promise<VpnFile> {
  const next = { ...(await readVpnFile()), ...patch }
  await mkdir(serverFilesDirectory(), { recursive: true })
  // Why: cached before the write so an overlapping update builds on this one.
  cachedFile = next
  await writeCredentialFileAtomic(settingsPath(), Buffer.from(JSON.stringify(next, null, 2)))
  return next
}

/** The .ovpn holds the client key, so like server passwords it is never stored in plaintext. */
export async function saveVpnProfile(profile: string, remote: string): Promise<void> {
  if (!canSealServerPasswords()) {
    failVpn('cannot-encrypt', 'This computer cannot encrypt the VPN profile, so it was not saved')
  }
  await mkdir(serverFilesDirectory(), { recursive: true })
  await writeCredentialFileAtomic(profilePath(), getSecretStore().encryptString(profile))
  await updateVpnFile({ profile: { remote, importedAt: Date.now() } })
}

export async function loadVpnProfile(): Promise<string> {
  let sealed: Buffer
  try {
    sealed = await readFile(profilePath())
  } catch {
    return failVpn('profile-missing', 'Import the VPN profile first')
  }
  try {
    return getSecretStore().decryptString(sealed)
  } catch {
    return failVpn('profile-missing', 'The VPN profile could not be read from the Keychain')
  }
}

export async function removeVpnProfile(): Promise<void> {
  await rm(profilePath(), { force: true })
  await updateVpnFile({ profile: null })
}
