// Checks what the assistant proposes. Its JSON is untrusted: everything that
// reaches the UI is rebuilt here from known kinds, names and values.

import { getAction } from '../shared/actions'
import { INSTANCE_TABS, type AssistantTab, type Proposal } from '../shared/assistant'
import { isValidName, MAIN_NAME } from '../shared/names'
import type { AppSettings } from '../shared/types'
import { pickValid } from './settings'

export const MAX_PROPOSALS = 3

export interface ProposalContext {
  /** Instances that can be started, main included. */
  active: string[]
  settings: AppSettings
  isDir: (path: string) => boolean
}

/** The proposals of a reply's blocks that are valid, and how many were not. */
export function readProposals(blocks: string[], ctx: ProposalContext): { proposals: Proposal[]; rejected: number } {
  const proposals: Proposal[] = []
  let rejected = 0
  for (const block of blocks) {
    let parsed: unknown
    try {
      parsed = JSON.parse(block)
    } catch {
      rejected++
      continue
    }
    for (const item of Array.isArray(parsed) ? parsed : [parsed]) {
      const p = typeof item === 'object' && item !== null ? readProposal(item as Record<string, unknown>, ctx) : null
      if (p && proposals.length < MAX_PROPOSALS) proposals.push(p)
      else rejected++
    }
  }
  return { proposals, rejected }
}

export function readProposal(j: Record<string, unknown>, ctx: ProposalContext): Proposal | null {
  const { active } = ctx
  const isActive = (v: unknown): v is string => typeof v === 'string' && active.includes(v)
  const isManaged = (v: unknown): v is string => isActive(v) && v !== MAIN_NAME
  const isNew = (v: unknown): v is string => typeof v === 'string' && isValidName(v) && !active.includes(v)

  switch (j.kind) {
    case 'settings':
      return readSettings(j.set, ctx)
    case 'open':
      return readPage(j, isActive)
    case 'create':
      if (!isNew(j.name)) return null
      if (j.from === undefined || j.from === null || j.from === '') return { kind: 'create', name: j.name }
      return isActive(j.from) ? { kind: 'create', name: j.name, from: j.from } : null
    case 'rename':
      return isManaged(j.name) && isNew(j.to) ? { kind: 'rename', name: j.name, to: j.to } : null
    case 'share':
      return isManaged(j.name) && typeof j.on === 'boolean' ? { kind: 'share', name: j.name, on: j.on } : null
    case 'start':
      return isActive(j.name) ? { kind: 'start', name: j.name } : null
    case 'remove': {
      const names = Array.isArray(j.names) ? [...new Set(j.names as unknown[])] : []
      return names.length > 0 && names.every(isManaged) ? { kind: 'remove', names } : null
    }
    case 'action': {
      const action = getAction(j.action)
      return action && isActive(j.name) ? { kind: 'action', name: j.name, action: action.id } : null
    }
    default:
      return null
  }
}

/** All or nothing: a card that leaves out a part would not do what the text says. */
function readSettings(set: unknown, { settings, isDir }: ProposalContext): Proposal | null {
  if (typeof set !== 'object' || set === null || Array.isArray(set)) return null
  const input = set as Record<string, unknown>
  const { cliPath, instanceFolders, folderRules, ...valid } = pickValid(input)
  if (cliPath !== undefined || instanceFolders !== undefined || folderRules !== undefined) return null
  if (Object.keys(valid).length !== Object.keys(input).length) return null
  if (valid.defaultCwd && !isDir(valid.defaultCwd)) return null
  const changes = Object.entries(valid).filter(([k, v]) => settings[k as keyof AppSettings] !== v)
  return changes.length > 0 ? { kind: 'settings', set: Object.fromEntries(changes) } : null
}

function readPage(j: Record<string, unknown>, isActive: (v: unknown) => v is string): Proposal | null {
  switch (j.page) {
    case 'instances':
    case 'projects':
    case 'removed':
    case 'sessions':
    case 'library':
    case 'health':
    case 'settings':
      return { kind: 'open', page: j.page }
    case 'instance': {
      if (!isActive(j.name)) return null
      const tab = (Object.keys(INSTANCE_TABS) as AssistantTab[]).find((t) => t === j.tab)
      return { kind: 'open', page: 'instance', name: j.name, ...(tab && { tab }) }
    }
    default:
      return null
  }
}
