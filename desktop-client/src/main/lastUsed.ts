// An instance's "last used" time is the modified time of its .claude.json.
// Claude Code may rewrite that file whenever it runs, including when the app
// runs it for a check or an action, so the app puts the time back afterwards.

import { stat, utimes } from 'node:fs/promises'
import { stateFile } from './paths'

/** Runs `work`, then restores the modified time of the instance's state file if it changed. */
export async function keepLastUsed<T>(name: string, work: () => Promise<T>): Promise<T> {
  const file = stateFile(name)
  const before = await stat(file).catch(() => null)
  try {
    return await work()
  } finally {
    const after = before ? await stat(file).catch(() => null) : null
    if (before && after && after.mtimeMs !== before.mtimeMs) await utimes(file, before.atime, before.mtime).catch(() => undefined)
  }
}
