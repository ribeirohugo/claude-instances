// The assistant in the sidebar: what it may be asked, and what it may propose.
// Used by the main process and the UI.
//
// It is Claude Code without any tool, so it can only write text. To change
// something it writes a proposal, which the app checks against the list below
// and shows with a button: nothing happens until the user clicks it.

import type { ActionId } from './actions'
import { commandFor } from './names'
import type { AppSettings } from './types'

/**
 * Arguments of every message. No tools, no MCP servers, and none of the
 * instance's instructions, hooks, plugins or skills; nothing is added to its
 * history. The prompt goes in through stdin, and the instructions through a
 * file in the working folder: on Windows the arguments may pass through
 * cmd.exe, which would interpret them.
 */
export const ASSISTANT_PROMPT_FILE = 'system-prompt.md'
export const ASSISTANT_ARGS: readonly string[] = [
  '-p',
  '--model',
  'haiku',
  '--effort',
  'low',
  '--safe-mode',
  '--strict-mcp-config',
  '--disable-slash-commands',
  '--no-session-persistence',
  '--system-prompt-file',
  ASSISTANT_PROMPT_FILE,
  '--output-format',
  'stream-json',
  '--verbose',
  '--include-partial-messages',
  '--tools',
  ''
]

/** The same as a command line to show. It leaves out what was asked. */
export function assistantCommand(name: string): string {
  return [commandFor(name), ...ASSISTANT_ARGS.map((a) => a || '""')].join(' ')
}

/** Longest message the user can send. */
export const MAX_QUESTION = 4000

/**
 * Settings the assistant may propose to change. Not `cliPath`: it is a program
 * the app runs, so only the user sets it. Not the folders of instances and the
 * folder rules either: they hold paths, which are not sent to it.
 */
export type AssistantSetting = Exclude<keyof AppSettings, 'cliPath' | 'instanceFolders' | 'folderRules'>

export type Proposal =
  | { kind: 'settings'; set: Partial<Pick<AppSettings, AssistantSetting>> }
  | { kind: 'open'; page: 'instances' | 'projects' | 'removed' | 'sessions' | 'library' | 'health' | 'settings' }
  | { kind: 'open'; page: 'instance'; name: string; tab?: AssistantTab }
  /** `from`: copy the setup of main or of an instance; without it, start empty. */
  | { kind: 'create'; name: string; from?: string }
  | { kind: 'rename'; name: string; to: string }
  | { kind: 'share'; name: string; on: boolean }
  | { kind: 'start'; name: string }
  /** Only opens the app's delete dialog, where the user decides. */
  | { kind: 'remove'; names: string[] }
  /** One of src/shared/actions.ts. */
  | { kind: 'action'; name: string; action: ActionId }

/** Tabs of an instance's page, as it calls them. */
export const INSTANCE_TABS = {
  overview: 'Overview',
  actions: 'Actions',
  sessions: 'Sessions',
  compare: 'Compare',
  folders: 'Trusted folders',
  library: 'Skills & agents',
  settings: 'settings.json',
  memory: 'CLAUDE.md',
  keybindings: 'Keybindings',
  shell: 'Shell',
  inspect: 'Inspect'
} as const
export type AssistantTab = keyof typeof INSTANCE_TABS

export interface AssistantMessage {
  role: 'user' | 'assistant'
  text: string
  /** What the assistant proposed in this message, and whether the user did it. */
  proposed?: string[]
}

export interface AssistantRequest {
  /** The instance, or main, whose login and plan answer. */
  instance: string
  /** The conversation so far. The last message is the new question. */
  messages: AssistantMessage[]
  /** What the app shows now, as JSON. */
  state: string
}

export type AssistantReply =
  | { outcome: 'done'; text: string; proposals: Proposal[] }
  /** The user stopped it. */
  | { outcome: 'stopped' }
  | { outcome: 'failed'; reason: string }

// ---- reading a reply -------------------------------------------------------------

/** Proposals are JSON in a code block with this language. */
export const PROPOSAL_LANG = 'claude-instances'
const FENCE = '```' + PROPOSAL_LANG
const BLOCK = new RegExp(FENCE + '[^\\S\\n]*\\r?\\n([\\s\\S]*?)```', 'g')

/** Splits a reply, finished or not, into the text to show and the proposals' JSON. */
export function splitReply(raw: string): { text: string; blocks: string[] } {
  const blocks: string[] = []
  let text = raw.replace(BLOCK, (_all, json: string) => {
    blocks.push(json.trim())
    return ''
  })
  // A block that is still being written.
  const open = text.indexOf(FENCE)
  if (open >= 0) text = text.slice(0, open)
  else {
    const tail = /`{2,3}[a-z-]*$/.exec(text)
    // Only what can still become one: not the end of another code block.
    const inCode = tail !== null && text.slice(0, tail.index).split('```').length % 2 === 0
    if (tail && !inCode && FENCE.startsWith(tail[0])) text = text.slice(0, tail.index)
  }
  return { text: text.replace(/\n{3,}/g, '\n\n').trim(), blocks }
}
