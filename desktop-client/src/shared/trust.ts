// The folders Claude Code was told to trust, as shown on an instance's page.

import { normalizeFolder } from './projects'

/**
 * The folders that keep any of `removed` trusted once those are no longer in
 * the list, because they are above it: Claude Code also trusts what is inside
 * a trusted folder.
 */
export function stillCovering(removed: readonly string[], all: readonly string[], platform: string): string[] {
  const norm = (p: string): string => normalizeFolder(p, '', platform)
  const gone = removed.map(norm)
  return all.filter((folder) => {
    const f = norm(folder)
    const prefix = f.endsWith('/') ? f : f + '/'
    return !gone.includes(f) && gone.some((g) => g.startsWith(prefix))
  })
}
