import { describe, expect, it, vi } from 'vitest'
import type { CliRun } from '../shared/types'
import { claudeInvocation, runAction } from './actions'
import type { Cli } from './cli'

describe('claudeInvocation', () => {
  it('runs a claude executable directly', () => {
    expect(claudeInvocation('/usr/local/bin/claude', ['auth', 'logout'])).toEqual({
      program: '/usr/local/bin/claude',
      args: ['auth', 'logout']
    })
    expect(claudeInvocation('C:\\Users\\Me\\.local\\bin\\claude.exe', ['doctor'])).toEqual({
      program: 'C:\\Users\\Me\\.local\\bin\\claude.exe',
      args: ['doctor']
    })
  })

  it('runs an npm .cmd shim through cmd.exe', () => {
    expect(claudeInvocation('C:\\Program Files\\nodejs\\claude.cmd', ['mcp', 'list'])).toEqual({
      program: 'cmd.exe',
      args: ['/d', '/c', 'claude', 'mcp', 'list']
    })
  })

  it('returns null when claude is not installed', () => {
    expect(claudeInvocation(null, ['doctor'])).toBeNull()
  })
})

function fakeCli(): Cli & { notes: CliRun[] } {
  const notes: CliRun[] = []
  return {
    notes,
    note: (args: string[], stdout: string, stderr = '', exitCode = 0, display?: string) => {
      const run: CliRun = { id: notes.length + 1, args, display, quiet: false, startedAt: 0, finishedAt: 0, exitCode, stdout, stderr }
      notes.push(run)
      return run
    },
    external: vi.fn()
  } as unknown as Cli & { notes: CliRun[] }
}

describe('runAction', () => {
  it('refuses ids that are not in the action list', async () => {
    const open = vi.fn()
    await expect(runAction(fakeCli(), 'work', 'auth logout; calc', open)).rejects.toThrow(/Unknown action/)
    expect(open).not.toHaveBeenCalled()
  })

  it('opens interactive actions in a terminal with their fixed arguments', async () => {
    const cli = fakeCli()
    const open = vi.fn().mockResolvedValue(undefined)
    const run = await runAction(cli, 'work', 'login', open)
    expect(open).toHaveBeenCalledWith('work', 'auth login')
    expect(run.exitCode).toBe(0)
    expect(run.display).toBe('claude-work auth login')
    expect(cli.external).not.toHaveBeenCalled()
  })

  it('reports a terminal that could not be opened', async () => {
    const run = await runAction(fakeCli(), 'work', 'setup-token', vi.fn().mockRejectedValue(new Error('No terminal emulator found')))
    expect(run.exitCode).toBe(1)
    expect(run.stderr).toContain('No terminal emulator found')
  })
})
