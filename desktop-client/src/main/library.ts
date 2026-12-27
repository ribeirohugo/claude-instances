// The skills, agents and commands in the config folder of an
// instance: listing them with what they add to every session, creating and
// deleting them, and turning them on and off in settings.json.
//
// What Claude Code does with each was checked by reading its requests: it
// lists a line for each one that is on, and loads the rest when it is used.

import { lstat, mkdir, readdir, readFile, realpath, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { isPathPart, LIBRARY_FOLDERS, LIBRARY_KINDS, libraryNameProblem, parseLibraryFile, statesFor, type LibraryKind, type LibraryState } from '../shared/library'
import type { Library, LibraryItem } from '../shared/types'
import { saveConfig, versionOf } from './configFiles'
import { setJsonKey } from './jsonEdit'
import { configDir } from './paths'

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

// ---- what is in a file -----------------------------------------------------------

function scalar(first: string, more: string[]): string {
  const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim()
  if (/^[|>][-+\d]*(?:\s+#.*)?$/.test(first)) return oneLine(more.join(' '))
  const text = oneLine([first, ...more].join(' '))
  if (text.startsWith('"')) {
    try {
      return oneLine(String(JSON.parse(text)))
    } catch {
      return text.replace(/^"|"$/g, '')
    }
  }
  if (text.startsWith("'")) return text.replace(/^'|'$/g, '').replace(/''/g, "'")
  return text.replace(/(?:^|\s)#.*$/, '')
}

/** The fields at the top of a file, each on one line, and the text after them. Enough YAML for the ones read here. */
export function frontmatter(source: string): { fields: Record<string, string>; body: string } {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const m = /^---[ \t]*\n((?:.*\n)*?)---[ \t]*(?:\n|$)/.exec(text)
  if (!m) return { fields: {}, body: text }
  const fields: Record<string, string> = {}
  const lines = m[1].split('\n')
  for (let i = 0; i < lines.length; i++) {
    const field = /^([\w-]+):(?:[ \t]+(.*))?$/.exec(lines[i])
    if (!field) continue
    const more: string[] = []
    while (i + 1 < lines.length && /^(?:[ \t]|- |$)/.test(lines[i + 1])) more.push(lines[++i])
    fields[field[1]] = scalar((field[2] ?? '').trim(), more)
  }
  return { fields, body: text.slice(m[0].length) }
}

/** About how many tokens a text is: 3.5 characters each, and one for each Chinese, Japanese or Korean character. */
export function estimateTokens(text: string): number {
  const wide = text.match(/[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/g)?.length ?? 0
  return Math.ceil(wide + (text.length - wide) / 3.5)
}

/** Claude Code cuts longer descriptions of skills and commands. */
const MAX_LISTED = 1536

/** Describes a file, given what the settings say of it. */
export function describeItem(file: string, text: string, link: boolean, stateOf: (kind: LibraryKind, id: string) => LibraryState): LibraryItem {
  const { kind, id: pathId } = parseLibraryFile(file)!
  const { fields, body } = frontmatter(text)
  const agent = kind === 'agent'
  const id = agent ? (fields.name ?? '') : pathId
  const firstLine = body.split('\n').find((l) => l.trim()) ?? ''
  const description = fields.description || (agent ? '' : firstLine.replace(/^#+\s*/, '').trim())
  const ignored = agent && (!id || !description || id.length > 256 || id.startsWith('-') || id.includes(':'))
  const state = ignored ? 'on' : stateOf(kind, id)
  const manual = !agent && /^true$/i.test(fields['disable-model-invocation'] ?? '')

  let line = ''
  if (ignored || manual || state === 'off' || state === 'user-invocable-only') line = ''
  else if (state === 'name-only') line = `- ${id}\n`
  else if (agent) line = `- ${id}: ${description} (Tools: ${fields.tools || 'All tools'})\n`
  else {
    const title = kind === 'skill' && fields.name && fields.name !== id ? `${id} (${fields.name})` : id
    line = `- ${title}: ${[description, fields.when_to_use].filter(Boolean).join(' - ').slice(0, MAX_LISTED)}\n`
  }
  return { kind, file, id, name: id || pathId, description, state, manual, ignored, link, tokens: line ? estimateTokens(line) : 0 }
}

// ---- settings.json ---------------------------------------------------------------

/** What turns an agent off. `Task` is the tool's old name, which still works. */
const agentRules = (id: string): string[] => [`Agent(${id})`, `Task(${id})`]

function denied(settings: Json): unknown[] {
  const deny = isObject(settings.permissions) ? settings.permissions.deny : undefined
  return Array.isArray(deny) ? deny : []
}

export function readState(settings: Json, kind: LibraryKind, id: string): LibraryState {
  if (kind === 'agent') return denied(settings).some((r) => agentRules(id).includes(r as string)) ? 'off' : 'on'
  const value = isObject(settings.skillOverrides) && Object.hasOwn(settings.skillOverrides, id) ? settings.skillOverrides[id] : 'on'
  return statesFor(kind).find((s) => s === value) ?? 'on'
}

function parseSettings(text: string | null): Json {
  if (!text?.trim()) return {}
  try {
    const json: unknown = JSON.parse(text)
    if (isObject(json)) return json
  } catch {
    // The reason could quote the file, which can hold tokens.
  }
  throw new Error('settings.json is not valid JSON. Correct it first')
}

/** settings.json with the state of one changed, and everything else as it was. */
export function withState(text: string | null, kind: LibraryKind, id: string, state: LibraryState): string {
  const settings = parseSettings(text)
  const source = text ?? ''
  if (readState(settings, kind, id) === state) return source
  const orNone = (o: Json): Json | undefined => (Object.keys(o).length > 0 ? o : undefined)
  if (kind !== 'agent') {
    const { [id]: _old, ...others } = isObject(settings.skillOverrides) ? settings.skillOverrides : {}
    return setJsonKey(source, 'skillOverrides', orNone(state === 'on' ? others : { ...others, [id]: state }))
  }
  const deny = denied(settings).filter((r) => !agentRules(id).includes(r as string))
  if (state === 'off') deny.push(agentRules(id)[0])
  const { deny: _deny, ...others } = isObject(settings.permissions) ? settings.permissions : {}
  return setJsonKey(source, 'permissions', orNone(deny.length > 0 ? { ...others, deny } : others))
}

const readText = (path: string): Promise<string | null> =>
  readFile(path, 'utf8').catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return null
    throw err
  })

// ---- the files ---------------------------------------------------------------------

/** Deeper folders than this are not looked at. */
const MAX_DEPTH = 5

/** The Markdown files under a folder, as paths in the config folder. Links are followed, each folder once. */
async function markdownFiles(dir: string, folder: string, depth = 1, seen = new Set<string>()): Promise<string[]> {
  const real = await realpath(join(dir, folder)).catch(() => null)
  if (!real || seen.has(real) || depth > MAX_DEPTH) return []
  seen.add(real)
  const found: string[] = []
  for (const name of (await readdir(real).catch(() => [])).filter(isPathPart)) {
    const file = `${folder}/${name}`
    const st = await stat(join(dir, file)).catch(() => null)
    if (st?.isDirectory()) found.push(...(await markdownFiles(dir, file, depth + 1, seen)))
    else if (st?.isFile() && parseLibraryFile(file)) found.push(file)
  }
  return found
}

async function libraryFiles(dir: string, kind: LibraryKind): Promise<string[]> {
  const folder = LIBRARY_FOLDERS[kind]
  if (kind !== 'skill') return markdownFiles(dir, folder)
  const names = (await readdir(join(dir, folder)).catch(() => [])).filter(isPathPart)
  return names.map((n) => `${folder}/${n}/SKILL.md`)
}

/** What is created or deleted as one: the folder of a skill, or the file. */
function unitOf(file: string): string {
  return file.startsWith('skills/') ? dirname(file) : file
}

/** Where a folder really is when a link takes it out of the config folder, or null. */
async function outside(dir: string, folder: string): Promise<string | null> {
  const [root, real] = await Promise.all([realpath(dir).catch(() => dir), realpath(join(dir, folder)).catch(() => null)])
  if (!real) return null
  const rel = relative(root, real)
  return rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel) ? real : null
}

/**
 * Refuses a change in a folder that is a link to another place, as `sync`
 * does: it would change that one too, such as the skills of main.
 */
export async function assertOwnFolder(name: string, file: string): Promise<void> {
  const folder = dirname(unitOf(file))
  const real = await outside(configDir(name), folder)
  if (real) throw new Error(`${folder} is a link to ${real}. Change it there`)
}

export async function readLibrary(name: string): Promise<Library> {
  const dir = configDir(name)
  let settings: Json = {}
  try {
    settings = parseSettings(await readText(join(dir, 'settings.json')))
  } catch {
    // Claude Code does not use it either. The editor says what is wrong.
  }
  const items: LibraryItem[] = []
  const links: Library['links'] = {}
  for (const kind of LIBRARY_KINDS) {
    const real = await outside(dir, LIBRARY_FOLDERS[kind])
    if (real) links[kind] = real
    for (const file of await libraryFiles(dir, kind)) {
      const text = await readFile(join(dir, file), 'utf8').catch(() => null)
      if (text === null) continue
      const link = await lstat(join(dir, unitOf(file))).then((s) => s.isSymbolicLink(), () => false)
      items.push(describeItem(file, text, link, (k, id) => readState(settings, k, id)))
    }
  }
  return { items: items.sort((a, b) => a.name.localeCompare(b.name)), links }
}

async function findItem(name: string, file: unknown): Promise<LibraryItem> {
  const item = (await readLibrary(name)).items.find((i) => i.file === file)
  if (!item) throw new Error('It is no longer there')
  return item
}

/** Creates one with a name and a description, and nothing else yet. Returns its file. */
export async function createItem(name: string, kind: unknown, label: unknown, description: unknown): Promise<string> {
  const dir = configDir(name)
  const k = LIBRARY_KINDS.find((x) => x === kind)
  if (!k) throw new Error(`Unknown kind: ${String(kind)}`)
  const id = String(label)
  const problem = libraryNameProblem(id)
  if (problem) throw new Error(problem)
  const about = String(description ?? '').replace(/\s+/g, ' ').trim()
  if (!about) throw new Error('Write a description')

  const folder = LIBRARY_FOLDERS[k]
  const file = k === 'skill' ? `${folder}/${id}/SKILL.md` : `${folder}/${id}.md`
  await assertOwnFolder(name, file)
  const taken = new Error(`'${id}' already exists`)
  // An agent's name can be in a file called something else.
  if ((await readLibrary(name)).items.some((i) => i.kind === k && i.id === id)) throw taken
  await mkdir(join(dir, folder), { recursive: true })
  try {
    if (k === 'skill') await mkdir(join(dir, folder, id))
    // A JSON string is a YAML one too. A command takes its name from the file only.
    const fields = [...(k === 'command' ? [] : [`name: ${id}`]), `description: ${JSON.stringify(about)}`]
    await writeFile(join(dir, file), `---\n${fields.join('\n')}\n---\n\n`, { encoding: 'utf8', flag: 'wx' })
  } catch (err) {
    throw (err as NodeJS.ErrnoException).code === 'EEXIST' ? taken : err
  }
  return file
}

/** Turns one on or off. Never over a change made meanwhile: it starts again from the new file instead. */
export async function setItemState(name: string, file: unknown, state: unknown): Promise<Library> {
  const item = await findItem(name, file)
  const next = statesFor(item.kind).find((s) => s === state)
  if (!next || item.ignored) throw new Error(`Not possible for ${item.name}: ${String(state)}`)
  const path = join(configDir(name), 'settings.json')
  for (let attempt = 0; attempt < 3; attempt++) {
    const text = await readText(path)
    const changed = withState(text, item.kind, item.id, next)
    if (changed === (text ?? '') || (await saveConfig(path, changed, versionOf(text))).saved) return readLibrary(name)
  }
  throw new Error('settings.json keeps changing. Try again in a moment')
}

/** Moves one to the trash: a skill with everything in its folder. Of a link, only the link goes. */
export async function deleteItem(name: string, file: unknown, trash: (path: string) => Promise<void>): Promise<Library> {
  const item = await findItem(name, file)
  await assertOwnFolder(name, item.file)
  const path = join(configDir(name), unitOf(item.file))
  await (item.link ? unlink(path) : trash(path))
  return readLibrary(name)
}
