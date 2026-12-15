// Instance name rules, kept in step with core/internal/domain/name.go.

export const NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/

/**
 * The original Claude Code (`claude`, ~/.claude). The CLI lists and inspects it
 * like an instance, but never creates, renames or removes it.
 */
export const MAIN_NAME = 'main'

export const RESERVED_NAMES = ['instance', 'instances', 'code', MAIN_NAME]

/** A name a managed instance can have (so never `main`). */
export function isValidName(name: string): boolean {
  return NAME_PATTERN.test(name) && !RESERVED_NAMES.includes(name)
}

/** A managed instance's name, or `main`: anything that can be started, inspected or checked. */
export function isInstanceOrMain(name: string): boolean {
  return name === MAIN_NAME || isValidName(name)
}

/** The command that starts an instance: `claude` for main, `claude-<name>` otherwise. */
export function commandFor(name: string): string {
  return name === MAIN_NAME ? 'claude' : `claude-${name}`
}

/** Returns a message explaining why a name is not allowed, or null if it is fine. */
export function nameProblem(name: string, existing: string[] = []): string | null {
  if (!name) return 'Enter a name'
  if (!NAME_PATTERN.test(name)) return 'Use lowercase letters, digits and dashes, starting with a letter or digit'
  if (name === MAIN_NAME) return `'${name}' is your main Claude Code (claude), pick another name`
  if (RESERVED_NAMES.includes(name)) return `'${name}' is reserved, pick another name`
  if (existing.includes(name)) return `An instance or config folder named '${name}' already exists`
  return null
}

/** A full session id (a UUID), as in core/internal/domain/session.go. */
export const SESSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function isSessionId(id: string): boolean {
  return SESSION_ID_PATTERN.test(id)
}
