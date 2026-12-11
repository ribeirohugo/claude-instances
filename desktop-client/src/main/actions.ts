// Runs a Claude Code action for an instance (see src/shared/actions.ts):
// interactive ones in a terminal window, the others in the background with
// the instance's config, recorded in the terminal panel.

import { actionCommand, getAction } from '../shared/actions'
import { commandFor } from '../shared/names'
import type { CliRun } from '../shared/types'
import type { Cli } from './cli'
import { keepLastUsed } from './lastUsed'
import { claudePath, instanceEnv } from './paths'

/** `mcp list` checks every server and `doctor` calls Anthropic: allow them time. */
const ACTION_TIMEOUT_MS = 2 * 60 * 1000

/**
 * How to start claude with these arguments, given where it was found: an npm
 * .cmd shim on Windows has to go through cmd.exe. The arguments are fixed
 * words from the action list, so cmd.exe sees nothing to interpret.
 */
export function claudeInvocation(path: string | null, args: readonly string[]): { program: string; args: string[] } | null {
  if (!path) return null
  if (/\.(cmd|bat)$/i.test(path)) return { program: 'cmd.exe', args: ['/d', '/c', 'claude', ...args] }
  return { program: path, args: [...args] }
}

export async function runAction(
  cli: Cli,
  name: string,
  id: unknown,
  openInTerminal: (name: string, args: string) => Promise<void>
): Promise<CliRun> {
  const action = getAction(id)
  if (!action) throw new Error(`Unknown action: ${String(id)}`)
  const display = actionCommand(commandFor(name), action)

  if (action.terminal) {
    try {
      await openInTerminal(name, action.args.join(' '))
      return cli.note([], `Opened ${display} in a new terminal window.\n`, '', 0, display)
    } catch (err) {
      return cli.note([], '', `${(err as Error).message}\n`, 1, display)
    }
  }

  const how = claudeInvocation(claudePath(), action.args)
  if (!how) return cli.note([], '', 'Claude Code (claude) was not found on PATH\n', 127, display)
  return keepLastUsed(name, () => cli.external(display, how.program, how.args, instanceEnv(name), ACTION_TIMEOUT_MS))
}
