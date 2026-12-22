// Reading and saving the config files the app edits (settings.json,
// CLAUDE.md, ...). A save never overwrites a change made on disk after the
// file was read, and never leaves a half-written file behind.

import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { ConfigFileContent, ConfigSaveResult } from '../shared/types'

/** Identifies a content of the file: null when it does not exist. */
export function versionOf(text: string | null): string | null {
  return text === null ? null : createHash('sha256').update(text, 'utf8').digest('hex')
}

export function readConfig(path: string): ConfigFileContent {
  const exists = existsSync(path)
  const text = exists ? readFileSync(path, 'utf8') : ''
  return { path, exists, text, version: versionOf(exists ? text : null) }
}

const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES'])
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * Writes the whole file or nothing: into a file next to it, then renamed over
 * it. A link is followed, so it stays a link. The file keeps its permissions;
 * a new one is readable by the user only.
 */
export async function writeAtomic(path: string, text: string): Promise<void> {
  const target = await realpath(path).catch(() => path)
  const dir = dirname(target)
  await mkdir(dir, { recursive: true })
  const mode = await stat(target).then(
    (s) => s.mode & 0o777,
    () => 0o600
  )
  const tmp = join(dir, `.${basename(target)}.${randomBytes(6).toString('hex')}.tmp`)
  await writeFile(tmp, text, { encoding: 'utf8', mode, flag: 'wx' })
  try {
    // On Windows a program that has the file open (an antivirus, an editor)
    // can make the rename fail for a moment.
    for (let attempt = 0; ; attempt++) {
      try {
        await rename(tmp, target)
        return
      } catch (err) {
        if (attempt >= 5 || !BUSY.has((err as NodeJS.ErrnoException).code ?? '')) throw err
        await sleep(50 * 2 ** attempt)
      }
    }
  } catch (err) {
    await unlink(tmp).catch(() => undefined)
    throw err
  }
}

/**
 * Saves text when the file on disk is still the one the edit started from
 * (`base`, from readConfig). Otherwise nothing is written, and the file as it
 * is now comes back.
 */
export async function saveConfig(path: string, text: string, base: string | null): Promise<ConfigSaveResult> {
  const now = versionOf(await readFile(path, 'utf8').catch(() => null))
  if (now !== base) return { saved: false, current: readConfig(path) }
  await writeAtomic(path, text)
  return { saved: true, current: { path, exists: true, text, version: versionOf(text) } }
}
