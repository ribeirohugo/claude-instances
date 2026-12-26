import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { promptArgs, taskPrompt } from '../shared/launch'
import { wrapperLines, type TerminalRequest } from './terminal'

const dir = mkdtempSync(join(tmpdir(), 'claude-instances-terminal-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const request = (over: Partial<TerminalRequest>): TerminalRequest => ({
  name: 'work',
  title: 'claude-work',
  launcher: 'C:\\bin\\claude-work.cmd',
  cwd: 'C:\\100% code',
  args: '-c',
  preference: 'auto',
  ...over
})

describe('wrapperLines', () => {
  it('runs the launcher with the arguments as typed', () => {
    expect(wrapperLines(request({}))).toEqual([
      '@echo off',
      'chcp 65001 >nul',
      'cd /d "C:\\100%% code"',
      'title claude-work',
      'call "C:\\bin\\claude-work.cmd" -c',
      '(goto) 2>nul & del "%~f0"'
    ])
  })

  it('refuses a text that would end its quotes or its line', () => {
    for (const bad of ['a" & calc & "', 'a\ncalc', 'a\r']) expect(() => wrapperLines(request({ prompt: ['--', bad] }))).toThrow()
  })

  // What matters is what Claude Code gets, after cmd.exe has read it twice: here, and in the launcher.
  it.runIf(process.platform === 'win32')('gives Claude Code the exact text of a task, and runs nothing in it', () => {
    const out = join(dir, 'out.json')
    const hacked = join(dir, 'hacked')
    writeFileSync(join(dir, 'claude.cjs'), `require('fs').writeFileSync(${JSON.stringify(out)}, JSON.stringify(process.argv.slice(2)))`)
    const launcher = join(dir, 'claude-work.cmd')
    writeFileSync(launcher, `@echo off\r\n"${process.execPath}" "${join(dir, 'claude.cjs')}" %*\r\n`)
    const texts = [
      'Fix the tests',
      '50% of %PATH% & | <x> (y) ^caret^ !bang! ; é 日本 `x` $HOME',
      'ends with \\',
      '--dangerously-skip-permissions',
      `say "hi" & echo x>${hacked}\n& echo x>${hacked}\n- two`
    ]
    for (const text of texts) {
      const prompt = taskPrompt(text, 'win32')
      const file = join(dir, 'open.cmd')
      writeFileSync(file, wrapperLines(request({ launcher, cwd: dir, args: '--model opus', prompt: promptArgs(prompt) })).join('\r\n') + '\r\n')
      spawnSync('cmd.exe', [`/d /s /c ""${file}""`], { windowsVerbatimArguments: true })
      expect(JSON.parse(readFileSync(out, 'utf8'))).toEqual(['--model', 'opus', '--', prompt])
      expect(existsSync(file)).toBe(false)
    }
    expect(existsSync(hacked)).toBe(false)
  })
})
