// Instance name rules, kept in step with src/claude-instances.ps1 and .sh.

export const NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/
export const RESERVED_NAMES = ['instance', 'instances', 'code']

export function isValidName(name: string): boolean {
  return NAME_PATTERN.test(name) && !RESERVED_NAMES.includes(name)
}

/** Returns a message explaining why a name is not allowed, or null if it is fine. */
export function nameProblem(name: string, existing: string[] = []): string | null {
  if (!name) return 'Enter a name'
  if (!NAME_PATTERN.test(name)) return 'Use lowercase letters, digits and dashes, starting with a letter or digit'
  if (RESERVED_NAMES.includes(name)) return `'${name}' is reserved, pick another name`
  if (existing.includes(name)) return `An instance or config folder named '${name}' already exists`
  return null
}
