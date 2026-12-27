// Unsaved edits of config files, so that going to another tab or page does not
// lose them. In memory only: these files can hold tokens, so nothing of them
// is stored anywhere else.

import type { ConfigFileContent } from '../../shared/types'

export interface Draft {
  /** The file the edit started from. */
  loaded: ConfigFileContent
  text: string
}

const drafts = new Map<string, Draft>()
// A name cannot have a slash.
const key = (name: string, file: string): string => `${name}/${file}`

export function getDraft(name: string, file: string): Draft | undefined {
  return drafts.get(key(name, file))
}

/** Keeps the text while it differs from the file; forgets it once it is saved or reverted. */
export function keepDraft(name: string, file: string, loaded: ConfigFileContent, text: string): void {
  if (text === loaded.text) drafts.delete(key(name, file))
  else drafts.set(key(name, file), { loaded, text })
}

/** Forgets the edit of a file that was deleted. */
export function forgetDraft(name: string, file: string): void {
  drafts.delete(key(name, file))
}

/** The edits of a renamed instance follow it. */
export function renameDrafts(from: string, to: string): void {
  for (const [k, draft] of drafts) {
    if (!k.startsWith(`${from}/`)) continue
    drafts.delete(k)
    drafts.set(to + k.slice(from.length), draft)
  }
}

/** Forgets the edits of an instance whose files were deleted. */
export function forgetDrafts(name: string): void {
  for (const k of drafts.keys()) if (k.startsWith(`${name}/`)) drafts.delete(k)
}
