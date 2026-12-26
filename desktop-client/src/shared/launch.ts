// Options of Claude Code the app offers when it opens an instance. They become
// arguments of its command, so the dialog can show exactly what will run.

export const MODELS = ['fable', 'opus', 'sonnet', 'haiku'] as const
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export const PERMISSION_MODES = ['manual', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'] as const
export type PermissionMode = (typeof PERMISSION_MODES)[number]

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
    o.permissionMode && `--permission-mode ${o.permissionMode}`,
    o.chrome && '--chrome',
    typed.trim(),
    // Last: their value is optional, so they would take a typed prompt for it.
    o.worktree && (o.worktreeName ? `--worktree ${o.worktreeName}` : '--worktree'),
    o.remoteControl && '--remote-control'
  ]
    .filter(Boolean)
    .join(' ')
}
