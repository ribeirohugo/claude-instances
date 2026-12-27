import { describe, expect, it } from 'vitest'
import { setJsonKey } from './jsonEdit'

/** As `claude-instances create` writes it: the CLI looks for these exact lines. */
const BADGE = `{
  "statusLine": { "type": "command", "command": "echo claude-work" },
  "companyAnnouncements": ["Claude Code instance: claude-work"]
}
`

describe('setJsonKey', () => {
  it('adds a key and leaves the rest as it was', () => {
    expect(setJsonKey(BADGE, 'a', { b: 1 })).toBe(BADGE.replace('"]\n}', '"],\n  "a": {\n    "b": 1\n  }\n}'))
  })

  it('is undone by taking the key out', () => {
    expect(setJsonKey(setJsonKey(BADGE, 'a', [1, 2]), 'a', undefined)).toBe(BADGE)
  })

  it('starts a file that is missing or empty', () => {
    for (const text of ['', ' \n', '{}', '{\n}\n']) expect(JSON.parse(setJsonKey(text, 'a', true)), text).toEqual({ a: true })
  })

  it('takes out the first, a middle, the last and the only key', () => {
    const text = '{ "a": 1, "b": [1, {"c": "}"}], "d": "x,\\"y" }'
    expect(JSON.parse(setJsonKey(text, 'a', undefined))).toEqual({ b: [1, { c: '}' }], d: 'x,"y' })
    expect(JSON.parse(setJsonKey(text, 'b', undefined))).toEqual({ a: 1, d: 'x,"y' })
    expect(JSON.parse(setJsonKey(text, 'd', undefined))).toEqual({ a: 1, b: [1, { c: '}' }] })
    expect(JSON.parse(setJsonKey('{"a":1}', 'a', undefined))).toEqual({})
    expect(setJsonKey(text, 'c', undefined)).toBe(text)
  })

  it('changes only the outer key, also when it is written twice or with escapes', () => {
    expect(JSON.parse(setJsonKey('{"x":{"a":1},"a":2}', 'a', 3))).toEqual({ x: { a: 1 }, a: 3 })
    expect(JSON.parse(setJsonKey('{"a":1,"a":2}', 'a', 3))).toEqual({ a: 3 })
    expect(JSON.parse(setJsonKey('{"a":1,"b":0,"\\u0061":2}', 'a', undefined))).toEqual({ b: 0 })
  })

  it('keeps Windows line ends', () => {
    const next = setJsonKey(BADGE.replace(/\n/g, '\r\n'), 'a', { b: 1 })
    expect(next.replace(/\r\n/g, '')).not.toContain('\n')
  })

  it('refuses what is not an object', () => {
    for (const text of ['[]', 'null', '{"a":1,}', 'x']) expect(() => setJsonKey(text, 'a', 1), text).toThrow()
  })
})
