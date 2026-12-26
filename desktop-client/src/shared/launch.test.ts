import { describe, expect, it } from 'vitest'
import { isWorktreeName, launchArgs, NO_LAUNCH_OPTIONS } from './launch'

const args = (o: Partial<typeof NO_LAUNCH_OPTIONS>, typed?: string): string => launchArgs({ ...NO_LAUNCH_OPTIONS, ...o }, typed)

describe('launchArgs', () => {
  it('adds nothing on its own', () => {
    expect(args({})).toBe('')
    expect(args({}, '  --verbose ')).toBe('--verbose')
  })

  it('writes each option', () => {
    expect(args({ model: 'opus', effort: 'high', permissionMode: 'plan', chrome: true })).toBe('--model opus --effort high --permission-mode plan --chrome')
    expect(args({ worktree: true, worktreeName: 'fix-1' })).toBe('--worktree fix-1')
    // A name alone does not turn it on.
    expect(args({ worktreeName: 'fix-1' })).toBe('')
  })

  it('keeps a typed prompt from becoming the value of an option', () => {
    expect(args({ model: 'opus', worktree: true, remoteControl: true }, '"fix the tests"')).toBe('--model opus "fix the tests" --worktree --remote-control')
  })
})

describe('isWorktreeName', () => {
  it('takes only names that are safe in a shell and as a branch', () => {
    for (const ok of ['a', 'fix-1', 'v1.2_test', 'a'.repeat(64)]) expect(isWorktreeName(ok), ok).toBe(true)
    for (const bad of ['', '-x', '.x', 'x.', 'a b', 'a&b', '%PATH%', 'a..b', '../x', 'a"b', 'a;b', 'a'.repeat(65)]) expect(isWorktreeName(bad), bad).toBe(false)
  })
})
