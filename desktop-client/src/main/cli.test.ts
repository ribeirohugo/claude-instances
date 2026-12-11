import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { CliRun } from '../shared/types'
import { MAIN_NAME, NAME_PATTERN, RESERVED_NAMES } from '../shared/names'
import { errorMessage, scriptVersion, splitArgs } from './cli'

const repoSrc = join(__dirname, '..', '..', '..', 'src')
const ps1 = join(repoSrc, 'claude-instances.ps1')
const sh = join(repoSrc, 'claude-instances.sh')

function run(partial: Partial<CliRun>): CliRun {
  return {
    id: 1,
    args: [],
    quiet: false,
    startedAt: 0,
    finishedAt: 1,
    exitCode: 1,
    stdout: '',
    stderr: '',
    ...partial
  }
}

describe('splitArgs', () => {
  it('splits on whitespace', () => {
    expect(splitArgs('create  work --copy-config')).toEqual(['create', 'work', '--copy-config'])
  })

  it('keeps quoted parts together', () => {
    expect(splitArgs(`run work "-p" 'hello world' "a b"`)).toEqual(['run', 'work', '-p', 'hello world', 'a b'])
  })

  it('returns nothing for a blank line', () => {
    expect(splitArgs('   ')).toEqual([])
  })
})

describe('errorMessage', () => {
  it('returns the first stderr line without the tool prefix', () => {
    expect(errorMessage(run({ stderr: "claude-instances: no instance named 'x'\nmore" }))).toBe(
      "no instance named 'x'"
    )
  })

  it('falls back to stdout, then to the exit code', () => {
    expect(errorMessage(run({ stdout: 'something broke' }))).toBe('something broke')
    expect(errorMessage(run({ exitCode: 3 }))).toBe('claude-instances exited with code 3')
  })
})

describe('scriptVersion', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-version-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('reads the version of both CLI scripts, and they match', () => {
    const v = scriptVersion(ps1)
    expect(v).toMatch(/^\d+\.\d+\.\d+$/)
    expect(scriptVersion(sh)).toBe(v)
  })

  it('returns null for launchers, unreadable files and files without a version', () => {
    expect(scriptVersion(join(dir, 'claude-instances.cmd'))).toBeNull()
    expect(scriptVersion(join(dir, 'missing.ps1'))).toBeNull()
    const none = join(dir, 'none.sh')
    writeFileSync(none, '#!/bin/sh\necho hi\n')
    expect(scriptVersion(none)).toBeNull()
  })
})

// src/shared/names.ts says it is kept in step with the CLI scripts: check it.
describe('name rules match the CLI scripts', () => {
  it('uses the same name pattern', () => {
    expect(readFileSync(ps1, 'utf8')).toContain(`'${NAME_PATTERN.source}'`)
    expect(readFileSync(sh, 'utf8')).toContain(`'${NAME_PATTERN.source.slice(1, -1)}'`)
  })

  it('reserves the same names', () => {
    const psReserved = /\$Reserved\s*=\s*@\(([^)]*)\)/.exec(readFileSync(ps1, 'utf8'))?.[1] ?? ''
    const psNames = [...psReserved.matchAll(/'([^']+)'/g)].map((m) => m[1])
    if (psReserved.includes('$MainName')) psNames.push(MAIN_NAME)
    expect(psNames.sort()).toEqual([...RESERVED_NAMES].sort())

    const shReserved = /instance\|instances\|code\|"\$MAIN_NAME"\) return 1/.test(readFileSync(sh, 'utf8'))
    expect(shReserved, 'valid_name() in claude-instances.sh reserves a different list').toBe(true)
  })
})
