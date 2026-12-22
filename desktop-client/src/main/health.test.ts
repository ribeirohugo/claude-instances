import { describe, expect, it } from 'vitest'
import { checkFixArgs, isSyncItem, parseDoctor, parseSyncPlan } from './health'

describe('parseDoctor', () => {
  it('reads a report, and skips what it does not know', () => {
    const report = parseDoctor(
      JSON.stringify({
        ok: false,
        checks: [
          { status: 'warn', id: 'launcher', title: 'Old launcher', detail: 'd', fix: 'f', fixArgs: ['create', 'work', '--force'] },
          { status: 'ok', title: 'From an older claude-instances' },
          { status: 'new-status', id: 'x', title: 'Unknown' },
          { status: 'info', id: 'x', title: 'Bad args', fixArgs: [1] }
        ]
      }),
      5
    )
    expect(report).toEqual({
      ok: false,
      checkedAt: 5,
      checks: [
        { status: 'warn', id: 'launcher', title: 'Old launcher', detail: 'd', fix: 'f', fixArgs: ['create', 'work', '--force'] },
        { status: 'ok', id: '', title: 'From an older claude-instances', detail: null, fix: null, fixArgs: null },
        { status: 'info', id: 'x', title: 'Bad args', detail: null, fix: null, fixArgs: null }
      ]
    })
  })

  it('is null for anything else', () => {
    for (const text of ['', 'not json', 'null', '{}', '{"ok":true}']) expect(parseDoctor(text)).toBeNull()
  })
})

describe('checkFixArgs', () => {
  it('accepts the fixes doctor gives', () => {
    for (const args of [['create', 'work', '--force'], ['share', 'work', 'home'], ['prune', '--yes'], ['run', 'demo'], ['run', 'main']]) {
      expect(checkFixArgs(args)).toEqual(args)
    }
  })

  it('refuses anything else', () => {
    for (const args of [
      null,
      [],
      'prune --yes',
      ['rm', 'work', '--purge', '--yes'],
      ['create', 'main', '--force'],
      ['create', 'work', '--copy-config'],
      ['share', '--all'],
      ['share'],
      ['prune'],
      ['run', 'work', '--dangerous'],
      ['run', '../x'],
      ['run', 1]
    ]) {
      expect(() => checkFixArgs(args), JSON.stringify(args)).toThrow('Not a fix')
    }
  })
})

describe('sync', () => {
  it('reads a plan', () => {
    const text = JSON.stringify({ from: 'main', to: 'work', items: [{ path: 'skills/a', state: 'missing' }, { path: 'x', state: 'odd' }, { path: '', state: 'same' }] })
    expect(parseSyncPlan(text)).toEqual({ from: 'main', to: 'work', items: [{ path: 'skills/a', state: 'missing' }] })
    expect(parseSyncPlan('{"from":"main"}')).toBeNull()
    expect(parseSyncPlan('nope')).toBeNull()
  })

  it('takes only paths inside the config folder, and no options', () => {
    for (const ok of ['settings.json', 'skills/review', 'agents/my agent.md']) expect(isSyncItem(ok), ok).toBe(true)
    for (const bad of ['', '--all', '-a', '/etc/passwd', '../x', 'skills/../../x', 'skills//x', 'a\\b', 'skills/.', 3, null]) expect(isSyncItem(bad), String(bad)).toBe(false)
  })
})
