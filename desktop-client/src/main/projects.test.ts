import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ProjectChange, ProjectLaunch } from '../shared/types'
import { describeProjects, findProjects, gitInfo, ProjectsStore, remoteLabel, scanProjects } from './projects'

let root: string
let file: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'claude-instances-projects-'))
  file = join(root, 'data', 'projects.json')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const HASH = '0123456789abcdef0123456789abcdef01234567'

function folder(...parts: string[]): string {
  const path = join(root, ...parts)
  mkdirSync(path, { recursive: true })
  return path
}

function repo(...parts: string[]): string {
  const path = folder(...parts)
  mkdirSync(join(path, '.git'))
  writeFileSync(join(path, '.git', 'HEAD'), 'ref: refs/heads/feat/x\n')
  writeFileSync(join(path, '.git', 'config'), '[core]\n\tbare = false\n[remote "fork"]\n\turl = https://example.com/no/no\n[remote "origin"]\n\turl = git@github.com:me/app.git\n')
  return path
}

/** A linked worktree of a repository, as `git worktree add` makes it. */
function worktree(main: string, path: string): string {
  const dir = join(main, '.git', 'worktrees', 'wt')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'HEAD'), 'ref: refs/heads/other\n')
  writeFileSync(join(dir, 'commondir'), '../..\n')
  mkdirSync(path, { recursive: true })
  writeFileSync(join(path, '.git'), `gitdir: ${dir}\n`)
  return path
}

describe('ProjectsStore', () => {
  it('keeps projects and their tasks across starts', () => {
    const path = folder('app')
    const store = new ProjectsStore(file)
    store.change({ kind: 'add', paths: [path] })
    const { id } = store.get()[0]
    store.change({ kind: 'add-task', id, text: '  fix the login\nand test it ' })
    store.change({ kind: 'add-task', id, text: 'other' })
    const [task, other] = store.get()[0].tasks
    store.change({ kind: 'done-task', id, task: task.id, done: true })
    store.change({ kind: 'remove-task', id, task: other.id })
    store.change({ kind: 'rename', id, name: 'My app' })
    store.opened(id, { instance: 'work', model: 'opus', effort: 'high' }, task.id, 5)

    const again = new ProjectsStore(file).get()
    expect(again).toEqual(store.get())
    expect(again[0]).toMatchObject({ path, name: 'My app', launch: { instance: 'work', model: 'opus', effort: 'high' } })
    expect(again[0].tasks).toMatchObject([{ text: 'fix the login\nand test it', done: true, started: { at: 5, instance: 'work' } }])
  })

  it('adds a folder once, and only one that exists', () => {
    const path = folder('app')
    const store = new ProjectsStore(file)
    store.change({ kind: 'add', paths: [path, path + '/'] })
    store.change({ kind: 'add', paths: [path] })
    expect(store.get()).toHaveLength(1)
    for (const bad of [join(root, 'gone'), 'relative', '']) expect(() => store.change({ kind: 'add', paths: [bad] })).toThrow('Folder not found')
  })

  it('keeps scheduled prompts, and starts none twice after a damaged file', () => {
    const store = new ProjectsStore(file)
    store.change({ kind: 'add', paths: [folder('app')] })
    const { id } = store.get()[0]
    const request = { text: ' go ', instance: 'claude-work', model: 'opus', effort: 'high', args: '--permission-mode plan --worktree a.b', when: 'time' as const }
    store.schedule(id, request, 50)
    store.schedule(id, { ...request, text: 'other' }, 60)
    const [first, other] = store.get()[0].schedules
    expect(first).toMatchObject({ text: 'go', at: 50, launch: { instance: 'claude-work', model: 'opus', effort: 'high' }, run: null })
    store.change({ kind: 'remove-schedule', id, schedule: other.id })
    store.renameInstance('claude-work', 'claude-job')
    expect(new ProjectsStore(file).get()).toEqual(store.get())
    expect(store.get()[0].schedules).toMatchObject([{ launch: { instance: 'claude-job' } }])

    for (const args of ['--x "a"', '& calc', '$(id)', 'a;b', '%PATH%', 'a\nb']) expect(() => store.schedule(id, { ...request, args }, 1)).toThrow('Not a valid schedule')
    expect(() => store.schedule(id, { ...request, text: ' ' }, 1)).toThrow('Write what to do')

    writeFileSync(file, readFileSync(file, 'utf8').replace('"run": null', '"run": "?"'))
    expect(new ProjectsStore(file).get()[0].schedules[0].run).toMatchObject({ outcome: 'missed' })
  })

  it('takes a project off the list and leaves its folder', () => {
    const path = folder('app')
    const store = new ProjectsStore(file)
    store.change({ kind: 'add', paths: [path] })
    const { id } = store.get()[0]
    store.change({ kind: 'remove', id })
    expect(store.get()).toEqual([])
    expect(existsSync(path)).toBe(true)
    expect(() => store.change({ kind: 'add-task', id, text: 'x' })).toThrow('no longer on the list')
  })

  it('refuses what is not valid, and changes nothing', () => {
    const store = new ProjectsStore(file)
    store.change({ kind: 'add', paths: [folder('app')] })
    const before = store.get()
    const { id } = before[0]
    for (const change of [{ kind: 'add-task', id, text: ' ' }, { kind: 'add-task', id, text: 'x'.repeat(4001) }, { kind: 'rename', id, name: '' }, { kind: 'other', id }, null]) {
      expect(() => store.change(change as ProjectChange)).toThrow()
    }
    expect(store.get()).toEqual(before)
  })

  it('never remembers a model or effort that is not on the lists', () => {
    const store = new ProjectsStore(file)
    store.change({ kind: 'add', paths: [folder('app')] })
    store.opened(store.get()[0].id, { instance: 'work', model: 'x & calc', effort: 'max;ls' } as unknown as ProjectLaunch)
    expect(store.get()[0].launch).toEqual({ instance: 'work', model: '', effort: '' })
  })

  it('follows an instance to its new name', () => {
    const store = new ProjectsStore(file)
    store.change({ kind: 'add', paths: [folder('app')] })
    const { id } = store.get()[0]
    store.change({ kind: 'add-task', id, text: 'x' })
    store.opened(id, { instance: 'a', model: '', effort: '' }, store.get()[0].tasks[0].id)
    store.renameInstance('a', 'b')
    expect(store.get()[0].launch?.instance).toBe('b')
    expect(store.get()[0].tasks[0].started?.instance).toBe('b')
  })

  it('keeps a copy of a file it cannot read', () => {
    folder('data')
    writeFileSync(file, '[{"id":')
    expect(new ProjectsStore(file).get()).toEqual([])
    expect(readFileSync(`${file}.bad`, 'utf8')).toBe('[{"id":')
  })
})

describe('remoteLabel', () => {
  it('shows where it is, never a login', () => {
    expect(remoteLabel('https://github.com/me/app.git')).toBe('github.com/me/app')
    expect(remoteLabel('https://me:ghp_secret@github.com/me/app.git')).toBe('github.com/me/app')
    expect(remoteLabel('https://token@dev.azure.com/org/p/_git/r?token=abc')).toBe('dev.azure.com/org/p/_git/r')
    expect(remoteLabel('https://a@b:secret@github.com/me/app')).toBe('github.com/me/app')
    expect(remoteLabel('git@github.com:me/app.git')).toBe('github.com/me/app')
    expect(remoteLabel('ssh://git@host.example:2222/me/app.git')).toBe('host.example/me/app')
    for (const local of ['C:\\repos\\app.git', 'C:/repos/app.git', '/srv/app.git', '../app', 'file:///srv/app']) expect(remoteLabel(local), local).toBeNull()
  })
})

describe('gitInfo', () => {
  it('reads the branch and origin', async () => {
    expect(await gitInfo(repo('app'))).toEqual({ branch: 'feat/x', remote: 'github.com/me/app' })
    expect(await gitInfo(folder('plain'))).toBeNull()
  })

  it('shows the commit when no branch is checked out', async () => {
    const path = repo('app')
    writeFileSync(join(path, '.git', 'HEAD'), HASH + '\n')
    expect((await gitInfo(path))?.branch).toBe('0123456')
  })

  it('reads a worktree, which has its own branch', async () => {
    const path = worktree(repo('app'), join(root, 'wt'))
    expect(await gitInfo(path)).toEqual({ branch: 'other', remote: 'github.com/me/app' })
  })
})

describe('describeProjects', () => {
  it('says when a folder is gone', async () => {
    const store = new ProjectsStore(file)
    const path = repo('app')
    store.change({ kind: 'add', paths: [path] })
    expect((await describeProjects(store.get()))[0]).toMatchObject({ exists: true, git: { branch: 'feat/x' } })
    rmSync(path, { recursive: true })
    expect((await describeProjects(store.get()))[0]).toMatchObject({ exists: false, git: null })
  })
})

describe('finding projects', () => {
  const paths = async (...from: string[]): Promise<string[]> =>
    [...(await findProjects(from.map((path) => ({ path, instance: null })))).found.values()].map((f) => f.path).sort()

  it('finds the folder itself, the repository it is in, and those inside it', async () => {
    const a = repo('code', 'a')
    const b = repo('code', 'group', 'b')
    expect(await paths(a)).toEqual([a])
    expect(await paths(folder('code', 'a', 'src', 'deep'))).toEqual([a])
    expect(await paths(join(root, 'code'))).toEqual([a, b])
  })

  it('leaves out dependencies, hidden folders and repositories inside another', async () => {
    const a = repo('code', 'a')
    repo('code', 'a', 'inner')
    repo('code', 'x', 'node_modules', 'dep')
    repo('code', '.cache', 'r')
    repo('code', '1', '2', '3', 'too-deep')
    expect(await paths(join(root, 'code'))).toEqual([a])
  })

  it('takes a worktree for its repository', async () => {
    const a = repo('code', 'a')
    expect(await paths(worktree(a, join(a, '.claude', 'worktrees', 'wt')))).toEqual([a])
  })

  it('skips folders that are gone or hold logins', async () => {
    repo('.ssh', 'r')
    expect(await paths(join(root, 'gone'), join(root, '.ssh'))).toEqual([])
  })

  it('tells who trusts each one, and which are on the list', async () => {
    const a = repo('code', 'a')
    const b = repo('code', 'b')
    const store = new ProjectsStore(file)
    store.change({ kind: 'add', paths: [b] })
    const trusted: Record<string, string[]> = { work: [join(root, 'code')], home: [a] }
    const scan = await scanProjects(null, ['work', 'home', 'main'], (n) => (trusted[n] ? Promise.resolve(trusted[n]) : Promise.reject(new Error('x'))), store.get())
    expect(scan).toMatchObject({
      projects: [
        { path: a, name: 'a', instances: ['work', 'home'], added: false },
        { path: b, name: 'b', instances: ['work'], added: true }
      ],
      partial: false,
      unreadable: ['main']
    })
  })
})
