// Claude Code commands the app can run for an instance, e.g. `claude auth
// logout` with the instance's config. The UI only ever sends an action's id;
// the arguments come from this list, so no other command can be run.

import type { LoginState } from './types'

export const ACTION_IDS = [
  'login',
  'logout',
  'auth-status',
  'setup-token',
  'doctor',
  'mcp-list',
  'plugin-list',
  'auto-mode-config',
  'auto-mode-reset'
] as const

export type ActionId = (typeof ACTION_IDS)[number]

export type ActionGroup = 'Account' | 'Health' | 'Configuration'

export interface ClaudeAction {
  id: ActionId
  group: ActionGroup
  label: string
  description: string
  /** Arguments for claude. */
  args: readonly string[]
  /** Interactive: opens in a terminal window instead of running in the background. */
  terminal?: boolean
  /** Asks before running, with this explanation. */
  confirm?: string
  /** Shown when a background run succeeds. */
  done?: string
  /** Changes the login: the app checks it again afterwards. */
  changesLogin?: boolean
  /** Prints something to read: the terminal panel opens to show it. */
  showsOutput?: boolean
  /** Only offered in these login states. */
  loginStates?: readonly LoginState[]
}

export const ACTIONS: readonly ClaudeAction[] = [
  {
    id: 'login',
    group: 'Account',
    label: 'Log in',
    description: 'Opens a terminal to sign in with your browser. Replaces the current login of this instance.',
    args: ['auth', 'login'],
    terminal: true,
    changesLogin: true
  },
  {
    id: 'logout',
    group: 'Account',
    label: 'Log out',
    description: "Removes this instance's login. Its settings, history and memory are kept.",
    args: ['auth', 'logout'],
    confirm:
      "Removes this instance's login from this computer. Its settings, history and memory are kept, and you can log in again at any time. Sessions of it that are open now may stop working.",
    done: 'Logged out',
    changesLogin: true,
    loginStates: ['logged-in', 'expired', 'rejected', 'unknown']
  },
  {
    id: 'auth-status',
    group: 'Account',
    label: 'Show login details',
    description: 'Prints the login method, account, organization and plan.',
    args: ['auth', 'status', '--text'],
    showsOutput: true
  },
  {
    id: 'setup-token',
    group: 'Account',
    label: 'Create a long-lived token',
    description: 'Opens a terminal to create an OAuth token for scripts and CI (needs a Claude subscription).',
    args: ['setup-token'],
    terminal: true
  },
  {
    id: 'doctor',
    group: 'Health',
    label: 'Run doctor',
    description: 'Checks the Claude Code installation, updates and the connection to Anthropic.',
    args: ['doctor'],
    showsOutput: true
  },
  {
    id: 'mcp-list',
    group: 'Configuration',
    label: 'List MCP servers',
    description: "Lists this instance's MCP servers and checks that each one answers.",
    args: ['mcp', 'list'],
    showsOutput: true
  },
  {
    id: 'plugin-list',
    group: 'Configuration',
    label: 'List plugins',
    description: 'Lists the plugins installed in this instance.',
    args: ['plugin', 'list'],
    showsOutput: true
  },
  {
    id: 'auto-mode-config',
    group: 'Configuration',
    label: 'Show auto mode config',
    description: 'Prints the auto mode rules in use, as JSON.',
    args: ['auto-mode', 'config'],
    showsOutput: true
  },
  {
    id: 'auto-mode-reset',
    group: 'Configuration',
    label: 'Reset auto mode',
    description: "Removes the autoMode section from this instance's settings.json.",
    args: ['auto-mode', 'reset', '--yes'],
    confirm: "Removes the autoMode section from this instance's settings.json, so auto mode goes back to its defaults.",
    done: 'Auto mode reset to its defaults'
  }
]

export const ACTION_GROUPS: readonly ActionGroup[] = ['Account', 'Health', 'Configuration']

export function getAction(id: unknown): ClaudeAction | undefined {
  return ACTIONS.find((a) => a.id === id)
}

/** Whether an action makes sense for an instance in this login state (unknown state: always). */
export function actionAvailable(action: ClaudeAction, state: LoginState | undefined): boolean {
  return !action.loginStates || state === undefined || action.loginStates.includes(state)
}

/** The command line an action runs, e.g. `claude-work auth logout`. */
export function actionCommand(command: string, action: ClaudeAction): string {
  return [command, ...action.args].join(' ')
}
