// The skills, agents and commands of an instance: which files they
// are, and what settings.json calls them. Tested against Claude Code 2.1.358.

import { NAME_PATTERN } from './names'

export const LIBRARY_KINDS = ['skill', 'agent', 'command'] as const
export type LibraryKind = (typeof LIBRARY_KINDS)[number]

/** The folder of each kind, in the config folder. */
export const LIBRARY_FOLDERS: Record<LibraryKind, string> = { skill: 'skills', agent: 'agents', command: 'commands' }

/** The values of `skillOverrides` in settings.json. An agent is only on or off. */
export const LIBRARY_STATES = ['on', 'name-only', 'user-invocable-only', 'off'] as const
export type LibraryState = (typeof LIBRARY_STATES)[number]

export function statesFor(kind: LibraryKind): readonly LibraryState[] {
  return kind === 'agent' ? ['on', 'off'] : LIBRARY_STATES
}

/** One name in a path: nothing hidden, and nothing that leads elsewhere. */
export function isPathPart(part: string): boolean {
  return part.trim() !== '' && !part.startsWith('.') && !/[/\\:\0]/.test(part)
}

/**
 * What a path in the config folder is (`skills/review/SKILL.md`), or null when
 * it is none of these. The id of a skill is its folder, whatever name its file
 * gives, and that of a command its path (`git:sync`). An agent's is in its file.
 */
export function parseLibraryFile(file: unknown): { kind: LibraryKind; id: string } | null {
  if (typeof file !== 'string') return null
  const parts = file.split('/')
  if (parts.length < 2 || !parts.every(isPathPart)) return null
  const last = parts[parts.length - 1]
  if (parts[0] === 'skills') return parts.length === 3 && last === 'SKILL.md' ? { kind: 'skill', id: parts[1] } : null
  if (!/.\.md$/.test(last)) return null
  const id = parts.slice(1).join(':').slice(0, -3)
  if (parts[0] === 'agents') return { kind: 'agent', id }
  return parts[0] === 'commands' ? { kind: 'command', id } : null
}

/** Why a new one cannot have this name, or null. */
export function libraryNameProblem(name: string): string | null {
  if (!name) return 'Enter a name'
  return NAME_PATTERN.test(name) && name.length <= 64 ? null : 'Use lowercase letters, digits and dashes, starting with a letter or digit'
}
