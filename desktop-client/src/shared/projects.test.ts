import { describe, expect, it } from 'vitest'
import { normalizeFolder, otherInstanceFor, renameInSettings, ruleFor, startFolder } from './projects'

const HOME = '/home/me'

describe('normalizeFolder', () => {
  it('expands ~ and tidies separators', () => {
    expect(normalizeFolder('~/work/', HOME, 'linux')).toBe('/home/me/work')
    expect(normalizeFolder('~', HOME, 'linux')).toBe('/home/me')
    expect(normalizeFolder('/a//b', HOME, 'linux')).toBe('/a/b')
  })

  it('ignores case where the system does', () => {
    expect(normalizeFolder('C:\\Users\\Me\\Work\\', 'C:\\Users\\Me', 'win32')).toBe('c:/users/me/work')
    expect(normalizeFolder('C:\\', 'C:\\Users\\Me', 'win32')).toBe('c:/')
    expect(normalizeFolder('/Work', HOME, 'linux')).toBe('/Work')
  })

  it('keeps network paths', () => {
    expect(normalizeFolder('\\\\server\\share\\repo', 'C:\\Users\\Me', 'win32')).toBe('//server/share/repo')
  })
})

describe('ruleFor', () => {
  const rules = [
    { pattern: '~/work/*', instance: 'work' },
    { pattern: '~/work/oss', instance: 'personal' },
    { pattern: '~/work', instance: 'base' },
    { pattern: '~/clients/**/infra', instance: 'ops' },
    { pattern: '', instance: 'empty' }
  ]

  it('matches a folder, its subfolders and patterns', () => {
    expect(ruleFor('~/work/api', rules, HOME, 'linux')?.instance).toBe('work')
    expect(ruleFor('/home/me/work/api/src', rules, HOME, 'linux')?.instance).toBe('work')
    expect(ruleFor('/home/me/clients/a/b/infra/tf', rules, HOME, 'linux')?.instance).toBe('ops')
    expect(ruleFor('/home/me/other', rules, HOME, 'linux')).toBeNull()
    // * is one folder name: ~/work itself is not under ~/work/*.
    expect(ruleFor('/home/me/work', rules.slice(0, 1), HOME, 'linux')).toBeNull()
  })

  it('prefers the most precise rule', () => {
    expect(ruleFor('/home/me/work/oss/lib', rules, HOME, 'linux')?.instance).toBe('personal')
  })

  it('does not take a folder for one that starts with the same letters', () => {
    expect(ruleFor('/home/me/work-old', rules, HOME, 'linux')).toBeNull()
  })

  it('ignores case on Windows', () => {
    const win = [{ pattern: 'C:\\Code\\Work\\*', instance: 'work' }]
    expect(ruleFor('c:\\code\\work\\API', win, 'C:\\Users\\Me', 'win32')?.instance).toBe('work')
  })
})

describe('otherInstanceFor', () => {
  const rules = [{ pattern: '~/work/*', instance: 'work' }]
  it('names the linked instance only when it is another one', () => {
    expect(otherInstanceFor('~/work/api', 'personal', rules, HOME, 'linux')).toBe('work')
    expect(otherInstanceFor('~/work/api', 'main', rules, HOME, 'linux')).toBe('work')
    expect(otherInstanceFor('~/work/api', 'work', rules, HOME, 'linux')).toBeNull()
    expect(otherInstanceFor('~/play', 'personal', rules, HOME, 'linux')).toBeNull()
  })
})

describe('startFolder', () => {
  it('uses the instance folder, then the default, then home', () => {
    const settings = { instanceFolders: { 'work': '/w' }, defaultCwd: '/d' }
    expect(startFolder('work', settings, HOME)).toBe('/w')
    expect(startFolder('x', settings, HOME)).toBe('/d')
    expect(startFolder('x', { instanceFolders: {}, defaultCwd: '' }, HOME)).toBe(HOME)
  })
})

describe('renameInSettings', () => {
  it('moves the folder and the rules to the new name', () => {
    const r = renameInSettings(
      { instanceFolders: { 'a': '/a', 'b': '/b' }, folderRules: [{ pattern: '/x', instance: 'a' }, { pattern: '/y', instance: 'b' }] },
      'a',
      'c'
    )
    expect(r.instanceFolders).toEqual({ 'c': '/a', 'b': '/b' })
    expect(r.folderRules).toEqual([{ pattern: '/x', instance: 'c' }, { pattern: '/y', instance: 'b' }])
  })
})
