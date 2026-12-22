import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../shared/types'
import { SettingsStore } from './settings'

const dir = mkdtempSync(join(tmpdir(), 'claude-instances-settings-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('SettingsStore', () => {
  it('keeps valid folders and rules, and drops the rest', () => {
    const store = new SettingsStore(join(dir, 'folders.json'))
    const good = { instanceFolders: { work: '/projects/work', main: '/code' }, folderRules: [{ pattern: '~/work/*', instance: 'work' }] }
    expect(store.update(good)).toMatchObject(good)
    expect(new SettingsStore(join(dir, 'folders.json')).get()).toMatchObject(good)
    const bad = [
      { instanceFolders: { 'Not valid': '/x' } },
      { instanceFolders: { work: '' } },
      { instanceFolders: [] },
      { folderRules: [{ pattern: '~/x', instance: '../x' }] },
      { folderRules: [{ pattern: '~/x', instance: 'work', extra: 1 }] },
      { folderRules: {} },
      { closeToTray: 'yes' }
    ]
    for (const patch of bad) expect(store.update(patch as never), JSON.stringify(patch)).toMatchObject({ ...good, closeToTray: false })
  })

  it('never sends messages on its own unless told to', () => {
    expect(DEFAULT_SETTINGS.autoStartSession).toBe(false)
    // Saved by a version without the setting.
    const path = join(dir, 'old.json')
    writeFileSync(path, JSON.stringify({ theme: 'light' }))
    expect(new SettingsStore(path).get()).toEqual({ ...DEFAULT_SETTINGS, theme: 'light' })
  })

  it('keeps how sessions are started', () => {
    const path = join(dir, 'kept.json')
    new SettingsStore(path).update({ sessionMessage: 'good morning', autoStartSession: true })
    expect(new SettingsStore(path).get()).toMatchObject({ sessionMessage: 'good morning', autoStartSession: true })
  })

  it('keeps the language, and ignores one the app does not have', () => {
    const path = join(dir, 'language.json')
    new SettingsStore(path).update({ language: 'pt-PT' })
    expect(new SettingsStore(path).get().language).toBe('pt-PT')
    writeFileSync(path, JSON.stringify({ language: 'tlh' }))
    expect(new SettingsStore(path).get().language).toBe('system')
  })

  it('keeps the last message when the new one could not start a session', () => {
    const store = new SettingsStore(join(dir, 'message.json'))
    store.update({ sessionMessage: 'good morning' })
    for (const sessionMessage of ['', '  ', '/usage', 'x'.repeat(201)]) store.update({ sessionMessage })
    expect(store.get().sessionMessage).toBe('good morning')
  })
})
