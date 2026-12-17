// The 5-hour session of a Claude plan: whether it is running, and the message
// that starts it. Claude counts the 5 hours from the first message, and only a
// message starts them. Used by the main process and the UI.

import { commandFor } from './names'
import type { PlanUsage, UsageLimit } from './types'

/**
 * Arguments that send a message, read from stdin, as cheaply as possible: the
 * cheapest model at low effort, without the instance's instructions, plugins
 * and MCP servers, without tools, and without adding a conversation to its
 * history.
 */
export const START_SESSION_ARGS: readonly string[] = [
  '-p',
  '--model',
  'haiku',
  '--effort',
  'low',
  '--safe-mode',
  '--no-session-persistence',
  '--tools',
  ''
]

/** Prints the plan usage without sending a prompt. Claude Code renews an expired access token for it. */
export const CHECK_USAGE_ARGS: readonly string[] = ['-p', '/usage', '--safe-mode', '--no-session-persistence']

export const MAX_SESSION_MESSAGE = 200

/** Whether a text can start a session: a slash command may not reach the model. */
export function isSessionMessage(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== '' && v.length <= MAX_SESSION_MESSAGE && !v.trim().startsWith('/')
}

/** The message to send: the one in the settings, on one line. */
export function sessionMessage(message: string): string {
  return message.trim().replace(/\s+/g, ' ')
}

/** The same as a command line to show, for an instance or main, e.g. `claude-work -p "hi" ...`. */
export function startSessionCommand(name: string, message: string): string {
  const [print, ...rest] = START_SESSION_ARGS
  return [commandFor(name), print, `"${sessionMessage(message).replace(/"/g, '\\"')}"`, ...rest.map((a) => a || '""')].join(' ')
}

/** The limit of the 5-hour session, under the name of either shape of the server's answer. */
export function sessionLimit(usage: PlanUsage): UsageLimit | undefined {
  return usage.limits.find((l) => l.kind === 'session' || l.kind === 'five_hour')
}

/** `unknown` when the usage does not tell, e.g. because it could not be read. */
export type PlanSessionState = 'running' | 'not-started' | 'unknown'

export function planSessionState(usage: PlanUsage, now = Date.now()): PlanSessionState {
  const limit = sessionLimit(usage)
  if (!limit) return 'unknown'
  // Also true of old numbers: a session runs until its reset time.
  if (limit.resetsAt !== null && Date.parse(limit.resetsAt) > now) return 'running'
  // Old numbers do not tell whether another one started since.
  if (usage.error !== null) return 'unknown'
  if (limit.resetsAt === null && limit.percent > 0) return 'unknown'
  return 'not-started'
}
