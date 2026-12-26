import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const root = mkdtempSync(join(tmpdir(), 'claude-instances-trust-'))
vi.stubEnv('CLAUDE_INSTANCES_DIR', join(root, 'instances'))
// paths.ts reads the variable when it loads.
const { pathRisk, readTrusted, trustedFolders, untrustFolders, withoutTrusted } = await import('./trust')
const { stateFile } = await import('./paths')
afterAll(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

const CLAUDE = JSON.stringify(
  {
    numStartups: 3,
    oauthAccount: { emailAddress: 'me@example.com' },
    projects: {
      'C:/code/a': { allowedTools: ['Bash'], hasTrustDialogAccepted: true },
      'C:/code/b': { hasTrustDialogAccepted: false },
      'C:/code/c': { hasTrustDialogAccepted: true }
    }
  },
  null,
  2
)

describe('the state file', () => {
  it('lists only the projects that were accepted', () => {
    expect(readTrusted(CLAUDE)).toEqual(['C:/code/a', 'C:/code/c'])
    expect(readTrusted('{}')).toEqual([])
    expect(readTrusted('')).toEqual([])
  })

  it('changes nothing but the trust', () => {
    const next = withoutTrusted(CLAUDE, (p) => p === 'C:/code/a')
    // Only the first `true` in the file, the one of C:/code/a, is different.
    expect(next).toBe(CLAUDE.replace('true', 'false'))
  })

  it('refuses a file it cannot read', () => {
    expect(() => readTrusted('{"projects":')).toThrow()
    expect(() => readTrusted('[]')).toThrow()
  })
})

describe('pathRisk', () => {
  it('knows folders with logins or keys', () => {
    const at = (p: string): string | null => pathRisk(p, 'C:\\Users\\me', 'win32')
    expect(at('C:/Users/me/AppData/Roaming/Mozilla/Firefox/Profiles/x.default')).toBe('private')
    expect(at('C:\\Users\\me\\.ssh')).toBe('private')
    expect(at('C:\\Users\\me\\code\\firefox')).toBeNull()
  })

  it('knows the home folder, and what is above it', () => {
    for (const p of ['C:\\', 'c:/users', 'C:\\Users\\me']) expect(pathRisk(p, 'C:\\Users\\me', 'win32')).toBe('broad')
    expect(pathRisk('/', '/home/me', 'linux')).toBe('broad')
    expect(pathRisk('/home/me/code', '/home/me', 'linux')).toBeNull()
  })
})

describe('the folders of an instance', () => {
  const name = 'work'
  const many = join(root, 'many')
  const app = join(many, 'app')
  const gone = join(root, 'gone')
  const used = new Date('2026-01-02T03:04:05Z')

  beforeAll(() => {
    for (const p of ['app', 'site']) mkdirSync(join(many, p, '.git'), { recursive: true })
    mkdirSync(join(stateFile(name), '..'), { recursive: true })
    const trusted = { hasTrustDialogAccepted: true }
    writeFileSync(stateFile(name), JSON.stringify({ userID: 'x', projects: { [many]: trusted, [app]: trusted, [gone]: trusted } }, null, 2))
    utimesSync(stateFile(name), used, used)
  })

  it('says which are gone, and which hold several projects', async () => {
    const list = await trustedFolders(name)
    expect(list).toHaveLength(3)
    expect(list.find((f) => f.path.endsWith('gone'))).toMatchObject({ exists: false, risk: null })
    expect(list.find((f) => f.path.endsWith('many'))).toMatchObject({ exists: true, risk: 'broad' })
    expect(list.find((f) => f.path.endsWith('app'))).toMatchObject({ exists: true, risk: null })
  })

  it('is empty without a file', async () => {
    expect(await trustedFolders('none')).toEqual([])
    expect(await untrustFolders('none', [gone])).toEqual([])
  })

  it('stops trusting only what is asked, and does not make the instance look used', async () => {
    const list = await untrustFolders(name, [gone, '/never/trusted', 7])
    expect(list.map((f) => f.path.split(/[\\/]/).pop())).toEqual(['many', 'app'])
    expect(JSON.parse(readFileSync(stateFile(name), 'utf8'))).toMatchObject({ userID: 'x', projects: { [gone]: { hasTrustDialogAccepted: false } } })
    expect(statSync(stateFile(name)).mtime.getTime()).toBe(used.getTime())
  })

  it.runIf(process.platform === 'win32')('takes C:/ and c:/ for one folder', async () => {
    const [upper, lower] = ['C:/x-y-z', 'c:/x-y-z']
    writeFileSync(stateFile(name), JSON.stringify({ projects: { [upper]: { hasTrustDialogAccepted: true }, [lower]: { hasTrustDialogAccepted: true } } }))
    expect((await trustedFolders(name)).map((f) => f.path)).toEqual(['C:\\x-y-z'])
    expect(await untrustFolders(name, ['C:\\x-y-z'])).toEqual([])
  })

  it('does not quote a file it cannot read', async () => {
    writeFileSync(stateFile(name), '{"secret": oops')
    await expect(trustedFolders(name)).rejects.toThrow('The list of trusted folders could not be read')
  })
})
