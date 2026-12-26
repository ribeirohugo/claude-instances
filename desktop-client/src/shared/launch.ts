// Options of Claude Code the app offers when it opens an instance. They become
// arguments of its command, so the dialog can show exactly what will run.

export const MODELS = ['fable', 'opus', 'sonnet', 'haiku'] as const
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export const PERMISSION_MODES = ['manual', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'] as const
export type PermissionMode = (typeof PERMISSION_MODES)[number]

export const SKIP_PERMISSIONS = '--dangerously-skip-permissions'

/** '' leaves it to the instance's settings. */
export interface LaunchOptions {
  model: (typeof MODELS)[number] | ''
  effort: (typeof EFFORTS)[number] | ''
  permissionMode: PermissionMode | ''
  /** Start in a new Git worktree. */
  worktree: boolean
  /** Its name; empty lets Claude Code pick one. */
  worktreeName: string
  chrome: boolean
  remoteControl: boolean
}

export const NO_LAUNCH_OPTIONS: LaunchOptions = {
  model: '',
  effort: '',
  permissionMode: '',
  worktree: false,
  worktreeName: '',
  chrome: false,
  remoteControl: false
}

/** A name that is safe as a folder, a branch and an argument in any shell. */
export function isWorktreeName(name: string): boolean {
  return /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,62}[A-Za-z0-9_-])?$/.test(name) && !name.includes('..')
}

/** The arguments for these options, with those the user typed. */
export function launchArgs(o: LaunchOptions, typed = ''): string {
  return [
    o.model && `--model ${o.model}`,
    o.effort && `--effort ${o.effort}`,
    // The same as --permission-mode bypassPermissions, under the name people know.
    o.permissionMode === 'bypassPermissions' ? SKIP_PERMISSIONS : o.permissionMode && `--permission-mode ${o.permissionMode}`,
    o.chrome && '--chrome',
    typed.trim(),
    // Last: their value is optional, so they would take a typed prompt for it.
    o.worktree && (o.worktreeName ? `--worktree ${o.worktreeName}` : '--worktree'),
    o.remoteControl && '--remote-control'
  ]
    .filter(Boolean)
    .join(' ')
}

// ---- starting with a task --------------------------------------------------------

export const MAX_TASK = 4000

/**
 * The text of a task as Claude Code gets it. On Windows it goes through cmd.exe,
 * which can pass neither line breaks nor double quotes safely.
 */
export function taskPrompt(text: string, platform: string): string {
  const clean = text
    .replace(/\r\n?/g, '\n')
    // A tab would complete a file name where the terminal types the command.
    .replace(/\t/g, '  ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
    .trim()
  return platform === 'win32' ? clean.replace(/\s*\n\s*/g, ' ').replace(/"/g, "'") : clean
}

/** The arguments that open a conversation with this prompt. They go last. */
export function promptArgs(prompt: string): string[] {
  // After --, a text starting with a dash is not taken for an option.
  return ['--', prompt]
}
