import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const root = mkdtempSync(join(tmpdir(), 'claude-instances-library-'))
vi.stubEnv('CLAUDE_INSTANCES_DIR', join(root, 'instances'))
// paths.ts reads the variable when it loads.
const { assertOwnFolder, createItem, deleteItem, describeItem, estimateTokens, frontmatter, readLibrary, setItemState, withState } = await import('./library')
afterAll(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

let name = ''
let dir = ''
let n = 0
beforeEach(() => {
  name = `t${++n}`
  dir = join(root, 'instances', name)
  mkdirSync(dir, { recursive: true })
})

function write(file: string, text: string, base = dir): void {
  mkdirSync(dirname(join(base, file)), { recursive: true })
  writeFileSync(join(base, file), text)
}
const settings = (): unknown => JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))
const on = (): 'on' => 'on'
/** A trash that only notes what it got. */
const trashed: string[] = []
const trash = async (path: string): Promise<void> => {
  trashed.push(path)
  rmSync(path, { recursive: true })
}

describe('frontmatter', () => {
  const field = (yaml: string): string => frontmatter(`---\n${yaml}\n---\nbody`).fields.description

  it('reads the ways a description is written', () => {
    expect(field('description: Plain: with a colon # comment')).toBe('Plain: with a colon')
    expect(field('description: "Quoted # \\"text\\""')).toBe('Quoted # "text"')
    expect(field("description: 'It''s # quoted'")).toBe("It's # quoted")
    expect(field('description: |\n  two\n\n  lines # kept\nname: x')).toBe('two lines # kept')
    expect(field('description: >-\n  folded\n  text')).toBe('folded text')
    expect(field('description: goes\n  on here')).toBe('goes on here')
    expect(field('metadata:\n  description: nested')).toBeUndefined()
  })

  it('needs it on the first line, with any line ends', () => {
    expect(frontmatter('\uFEFF---\r\nname: a\r\n---\r\nbody\r\n')).toEqual({ fields: { name: 'a' }, body: 'body\n' })
    expect(frontmatter('\n---\nname: a\n---\n').fields).toEqual({})
    expect(frontmatter('---\n---\nbody')).toEqual({ fields: {}, body: 'body' })
    expect(frontmatter('---\nname: a').fields).toEqual({})
  })
})

// The lines are those Claude Code 2.1.358 sent for files like these.
describe('what is added to every session', () => {
  const add = (file: string, text: string, state = on as Parameters<typeof describeItem>[3]): number => describeItem(file, text, false, state).tokens

  it('is a line with the name and the description', () => {
    expect(add('skills/plain/SKILL.md', '---\ndescription: one\nwhen_to_use: when testing\n---\nlong body')).toBe(estimateTokens('- plain: one - when testing\n'))
    expect(add('skills/folder/SKILL.md', '---\nname: other\ndescription: one\n---\n')).toBe(estimateTokens('- folder (other): one\n'))
    expect(add('commands/sub/deep.md', 'do it\nmore')).toBe(estimateTokens('- sub:deep: do it\n'))
    expect(add('agents/file.md', '---\nname: helper\ndescription: one\n---\n')).toBe(estimateTokens('- helper: one (Tools: All tools)\n'))
  })

  it('is the heading when a skill has no description', () => {
    expect(describeItem('skills/a/SKILL.md', '\n# Heading here\n\ntext', false, on).description).toBe('Heading here')
  })

  it('is cut when the description is very long', () => {
    expect(add('skills/a/SKILL.md', `---\ndescription: ${'x'.repeat(9000)}\n---\n`)).toBe(estimateTokens(`- a: ${'x'.repeat(1536)}\n`))
  })

  it('is less, or nothing, when it is not on', () => {
    const text = '---\ndescription: one\n---\n'
    expect(add('skills/a/SKILL.md', text, () => 'name-only')).toBe(estimateTokens('- a\n'))
    expect(add('skills/a/SKILL.md', text, () => 'user-invocable-only')).toBe(0)
    expect(add('skills/a/SKILL.md', text, () => 'off')).toBe(0)
    expect(add('skills/a/SKILL.md', '---\ndescription: one\ndisable-model-invocation: true\n---\n')).toBe(0)
  })

  it('is nothing for an agent that Claude Code ignores', () => {
    for (const text of ['no fields', '---\nname: a\n---\n', '---\ndescription: a\n---\n', '---\nname: a:b\ndescription: a\n---\n']) {
      expect(describeItem('agents/a.md', text, false, on), text).toMatchObject({ ignored: true, tokens: 0, name: expect.stringMatching(/^a/) })
    }
  })

  it('counts wide characters as a token each', () => {
    expect(estimateTokens('技能')).toBe(2)
    expect(estimateTokens('a'.repeat(35))).toBe(10)
  })
})

describe('withState', () => {
  const badge = '{\n  "statusLine": { "type": "command", "command": "echo claude-work" },\n  "permissions": {\n    "allow": ["Read"]\n  }\n}\n'

  it('turns a skill off and on again without touching the rest', () => {
    const off = withState(badge, 'skill', 'a', 'off')
    expect(off).toContain('"statusLine": { "type": "command", "command": "echo claude-work" }')
    expect(JSON.parse(off).skillOverrides).toEqual({ a: 'off' })
    expect(withState(off, 'skill', 'a', 'on')).toBe(badge)
  })

  it('denies an agent, and keeps the other rules', () => {
    const off = withState(badge, 'agent', 'a', 'off')
    expect(JSON.parse(off).permissions).toEqual({ allow: ['Read'], deny: ['Agent(a)'] })
    expect(JSON.parse(withState(off, 'agent', 'a', 'on')).permissions).toEqual({ allow: ['Read'] })
    const both = '{"permissions":{"deny":["Bash(rm *)","Task(a)","Agent(ab)"]}}'
    expect(JSON.parse(withState(both, 'agent', 'a', 'on'))).toEqual({ permissions: { deny: ['Bash(rm *)', 'Agent(ab)'] } })
    expect(JSON.parse(withState('{"permissions":{"deny":["Agent(a)"]}}', 'agent', 'a', 'on'))).toEqual({})
  })

  it('writes nothing when it is so already', () => {
    expect(withState(badge, 'skill', 'constructor', 'on')).toBe(badge)
    expect(withState(null, 'skill', 'a', 'on')).toBe('')
  })

  it('leaves a broken file alone, and does not quote it', () => {
    expect(() => withState('{"env":{"KEY":"secret"},}', 'skill', 'a', 'off')).toThrow(/^settings.json is not valid JSON. Correct it first$/)
  })
})

describe('the library of an instance', () => {
  it('lists what is there, and nothing else', async () => {
    write('skills/review/SKILL.md', '---\ndescription: Reviews\n---\n')
    write('skills/review/extra.md', 'x')
    write('skills/empty/notes.md', 'x')
    write('skills/.trash/SKILL.md', 'x')
    write('skills/group/nested/SKILL.md', 'x')
    write('agents/team/a-file.md', '---\nname: triage\ndescription: Sorts\n---\n')
    write('commands/git/sync.md', 'Sync it')
    write('settings.json', '{"skillOverrides":{"review":"name-only","git:sync":"off"},"permissions":{"deny":["Agent(triage)"]}}')
    const { items, links } = await readLibrary(name)
    expect(items.map((i) => [i.kind, i.id, i.file, i.state])).toEqual([
      ['command', 'git:sync', 'commands/git/sync.md', 'off'],
      ['skill', 'review', 'skills/review/SKILL.md', 'name-only'],
      ['agent', 'triage', 'agents/team/a-file.md', 'off']
    ])
    expect(links).toEqual({})
  })

  it('is empty without the folders', async () => {
    expect(await readLibrary(name)).toEqual({ items: [], links: {} })
  })

  it('creates each kind, and never over another one', async () => {
    expect(await createItem(name, 'skill', 'review', ' Says "hi": \n now ')).toBe('skills/review/SKILL.md')
    expect(await createItem(name, 'agent', 'triage', 'Sorts')).toBe('agents/triage.md')
    expect(await createItem(name, 'command', 'review', 'Runs')).toBe('commands/review.md')
    const { items } = await readLibrary(name)
    expect(items.find((i) => i.kind === 'skill')).toMatchObject({ id: 'review', description: 'Says "hi": now', state: 'on' })
    expect(items.find((i) => i.kind === 'agent')).toMatchObject({ id: 'triage', ignored: false })
    expect(readFileSync(join(dir, 'commands/review.md'), 'utf8')).not.toContain('name:')

    await expect(createItem(name, 'skill', 'review', 'x')).rejects.toThrow("'review' already exists")
    write('skills/half/notes.md', 'x')
    await expect(createItem(name, 'skill', 'half', 'x')).rejects.toThrow("'half' already exists")
    write('agents/other.md', '---\nname: hidden\ndescription: x\n---\n')
    await expect(createItem(name, 'agent', 'hidden', 'x')).rejects.toThrow("'hidden' already exists")
  })

  it('refuses bad names, kinds and descriptions', async () => {
    await expect(createItem(name, 'skill', '../x', 'x')).rejects.toThrow('Use lowercase')
    await expect(createItem(name, 'plugin', 'x', 'x')).rejects.toThrow('Unknown kind')
    await expect(createItem(name, 'skill', 'x', ' ')).rejects.toThrow('Write a description')
    expect(existsSync(join(dir, 'skills'))).toBe(false)
  })

  it('turns them off in settings.json', async () => {
    write('skills/a/SKILL.md', 'x')
    write('agents/f.md', '---\nname: b\ndescription: x\n---\n')
    expect((await setItemState(name, 'skills/a/SKILL.md', 'off')).items.find((i) => i.id === 'a')).toMatchObject({ state: 'off', tokens: 0 })
    await setItemState(name, 'agents/f.md', 'off')
    expect(settings()).toEqual({ skillOverrides: { a: 'off' }, permissions: { deny: ['Agent(b)'] } })
    await setItemState(name, 'skills/a/SKILL.md', 'on')
    await setItemState(name, 'agents/f.md', 'on')
    expect(settings()).toEqual({})
    await expect(setItemState(name, 'agents/f.md', 'name-only')).rejects.toThrow('Not possible')
    await expect(setItemState(name, 'skills/gone/SKILL.md', 'off')).rejects.toThrow('no longer there')
  })

  it('deletes the folder of a skill, and only the file of an agent', async () => {
    write('skills/a/SKILL.md', 'x')
    write('skills/a/more/notes.md', 'x')
    write('agents/b.md', 'x')
    write('agents/c.md', 'x')
    await deleteItem(name, 'skills/a/SKILL.md', trash)
    const left = await deleteItem(name, 'agents/b.md', trash)
    expect(trashed.slice(-2)).toEqual([join(dir, 'skills/a'), join(dir, 'agents/b.md')])
    expect(left.items.map((i) => i.file)).toEqual(['agents/c.md'])
    await expect(deleteItem(name, '../settings.json', trash)).rejects.toThrow('no longer there')
  })

  it('deletes a link, not what it points at', async () => {
    const target = join(root, `target-${n}`)
    write('SKILL.md', 'x', target)
    mkdirSync(join(dir, 'skills'))
    symlinkSync(target, join(dir, 'skills/linked'), 'junction')
    expect((await readLibrary(name)).items[0]).toMatchObject({ id: 'linked', link: true })
    trashed.length = 0
    expect((await deleteItem(name, 'skills/linked/SKILL.md', trash)).items).toEqual([])
    expect(trashed).toEqual([])
    expect(existsSync(join(target, 'SKILL.md'))).toBe(true)
  })

  it('changes nothing in a folder shared through a link, but can still turn its skills off', async () => {
    const shared = join(root, `shared-${n}`)
    write('a/SKILL.md', 'x', shared)
    symlinkSync(shared, join(dir, 'skills'), 'junction')
    const { items, links } = await readLibrary(name)
    expect(items.map((i) => i.id)).toEqual(['a'])
    expect(links.skill).toContain(`shared-${n}`)
    await expect(createItem(name, 'skill', 'b', 'x')).rejects.toThrow(/^skills is a link to .*\. Change it there$/)
    await expect(deleteItem(name, 'skills/a/SKILL.md', trash)).rejects.toThrow('is a link to')
    await expect(assertOwnFolder(name, 'skills/a/SKILL.md')).rejects.toThrow('is a link to')
    expect((await setItemState(name, 'skills/a/SKILL.md', 'off')).items[0].state).toBe('off')
    expect(existsSync(join(shared, 'a/SKILL.md'))).toBe(true)
  })

  it('does not follow a link round in circles', async () => {
    write('agents/a.md', 'x')
    symlinkSync(join(dir, 'agents'), join(dir, 'agents/loop'), 'junction')
    expect((await readLibrary(name)).items.map((i) => i.file)).toEqual(['agents/a.md'])
  })
})
