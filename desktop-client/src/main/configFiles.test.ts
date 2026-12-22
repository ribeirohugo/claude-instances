import { lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { readConfig, saveConfig, versionOf, writeAtomic } from './configFiles'

const dir = mkdtempSync(join(tmpdir(), 'claude-instances-config-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

let n = 0
const fresh = (): string => join(dir, `case-${++n}`, 'settings.json')

describe('saveConfig', () => {
  it('creates a file that did not exist', async () => {
    const path = fresh()
    const before = readConfig(path)
    expect(before).toMatchObject({ exists: false, text: '', version: null })
    const r = await saveConfig(path, '{}\n', before.version)
    expect(r).toEqual({ saved: true, current: { path, exists: true, text: '{}\n', version: versionOf('{}\n') } })
    expect(readFileSync(path, 'utf8')).toBe('{}\n')
  })

  it('saves over the version it read', async () => {
    const path = fresh()
    await writeAtomic(path, 'one')
    const r = await saveConfig(path, 'two', readConfig(path).version)
    expect(r.saved).toBe(true)
    expect(readFileSync(path, 'utf8')).toBe('two')
  })

  it('writes nothing when the file changed on disk, and returns that change', async () => {
    const path = fresh()
    await writeAtomic(path, 'one')
    const base = readConfig(path).version
    writeFileSync(path, 'changed elsewhere')
    const r = await saveConfig(path, 'mine', base)
    expect(r.saved).toBe(false)
    expect(r.current.text).toBe('changed elsewhere')
    expect(readFileSync(path, 'utf8')).toBe('changed elsewhere')

    // Saving over the version now on disk is what "save mine anyway" does.
    expect((await saveConfig(path, 'mine', r.current.version)).saved).toBe(true)
    expect(readFileSync(path, 'utf8')).toBe('mine')
  })

  it('notices a file created elsewhere, and one deleted elsewhere', async () => {
    const created = fresh()
    await writeAtomic(created, 'x')
    expect((await saveConfig(created, 'mine', null)).saved).toBe(false)

    const deleted = fresh()
    await writeAtomic(deleted, 'x')
    const base = readConfig(deleted).version
    rmSync(deleted)
    const r = await saveConfig(deleted, 'mine', base)
    expect(r).toMatchObject({ saved: false, current: { exists: false } })
  })
})

describe('writeAtomic', () => {
  it('leaves no temporary file behind', async () => {
    const path = fresh()
    await writeAtomic(path, 'a')
    await writeAtomic(path, 'b')
    expect(readdirSync(join(path, '..'))).toEqual(['settings.json'])
  })

  it.skipIf(process.platform === 'win32')('keeps the permissions of the file', async () => {
    const path = fresh()
    await writeAtomic(path, 'a')
    expect(statSync(path).mode & 0o777).toBe(0o600)
  })

  it('writes through a link, which stays a link', async () => {
    const real = fresh()
    await writeAtomic(real, 'real')
    const link = join(dir, 'link.json')
    try {
      symlinkSync(real, link)
    } catch {
      return // No links on this system (Windows without developer mode).
    }
    await writeAtomic(link, 'through the link')
    expect(readFileSync(real, 'utf8')).toBe('through the link')
    expect(lstatSync(link).isSymbolicLink()).toBe(true)
  })
})
