// Changes one key of a JSON file as text, so the rest keeps its formatting.
// The name badge in settings.json depends on that: the CLI finds it by its
// exact text (core/internal/adapter/filesystem/configs.go).

interface Member {
  key: string
  start: number
  valueStart: number
  end: number
}

function stringEnd(text: string, i: number): number {
  for (i++; text[i] !== '"'; i++) if (text[i] === '\\') i++
  return i + 1
}

function valueEnd(text: string, i: number): number {
  if (text[i] === '"') return stringEnd(text, i)
  if (text[i] !== '{' && text[i] !== '[') {
    while (!/[\s,}\]]/.test(text[i])) i++
    return i
  }
  for (let depth = 0; ; ) {
    const c = text[i]
    if (c === '"') {
      i = stringEnd(text, i)
      continue
    }
    if (c === '{' || c === '[') depth++
    if (c === '}' || c === ']') depth--
    i++
    if (depth === 0) return i
  }
}

/** The keys of the outer object. The text has been parsed before, so it is valid. */
function members(text: string): { open: number; close: number; list: Member[] } {
  const skip = (i: number, what: RegExp): number => {
    while (what.test(text[i])) i++
    return i
  }
  const open = text.indexOf('{')
  const list: Member[] = []
  for (let i = open + 1; ; ) {
    const start = skip(i, /[\s,]/)
    if (text[start] === '}') return { open, close: start, list }
    const keyEnd = stringEnd(text, start)
    const valueStart = skip(keyEnd, /[\s:]/)
    i = valueEnd(text, valueStart)
    list.push({ key: JSON.parse(text.slice(start, keyEnd)) as string, start, valueStart, end: i })
  }
}

/** Sets a key of the outer object, or takes it out when the value is undefined. Throws when the text is not a JSON object. */
export function setJsonKey(text: string, key: string, value: unknown): string {
  const source = text.trim() ? text : '{\n}\n'
  const json: unknown = JSON.parse(source)
  if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new Error('not an object')
  const { open, close, list } = members(source)
  // JSON.parse takes the last one when a key is there twice.
  const at = list.map((m) => m.key).lastIndexOf(key)
  if (value === undefined) {
    if (at < 0) return text
    const rest =
      list.length === 1
        ? source.slice(0, open + 1) + source.slice(close)
        : at === list.length - 1
          ? source.slice(0, list[at - 1].end) + source.slice(list[at].end)
          : source.slice(0, list[at].start) + source.slice(list[at + 1].start)
    return setJsonKey(rest, key, undefined)
  }
  const nl = source.includes('\r\n') ? '\r\n' : '\n'
  const encoded = JSON.stringify(value, null, 2).replace(/\n/g, `${nl}  `)
  if (at >= 0) return source.slice(0, list[at].valueStart) + encoded + source.slice(list[at].end)
  const member = `${nl}  ${JSON.stringify(key)}: ${encoded}`
  if (list.length === 0) return source.slice(0, open + 1) + member + nl + source.slice(close)
  const end = list[list.length - 1].end
  return `${source.slice(0, end)},${member}${source.slice(end)}`
}
