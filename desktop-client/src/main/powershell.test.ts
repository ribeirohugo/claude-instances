import { describe, expect, it } from 'vitest'
import { powershellArgs, psQuote } from './powershell'

describe('psQuote', () => {
  it('wraps values in single quotes so nothing is expanded', () => {
    expect(psQuote('work')).toBe("'work'")
    expect(psQuote('$env:USERPROFILE; calc')).toBe("'$env:USERPROFILE; calc'")
  })

  it('doubles single quotes inside the value', () => {
    expect(psQuote("it's")).toBe("'it''s'")
    expect(psQuote("'; Remove-Item C:\\ -Recurse; '")).toBe("'''; Remove-Item C:\\ -Recurse; '''")
  })
})

describe('powershellArgs', () => {
  it('passes the script as UTF-16LE base64 after the UTF-8 output preamble', () => {
    const args = powershellArgs('Write-Output "hi"')
    expect(args.slice(0, -1)).toEqual([
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-EncodedCommand'
    ])
    const script = Buffer.from(args[args.length - 1], 'base64').toString('utf16le')
    expect(script).toContain("$ProgressPreference = 'SilentlyContinue'")
    expect(script).toContain('UTF8Encoding')
    expect(script.endsWith('Write-Output "hi"')).toBe(true)
  })
})
