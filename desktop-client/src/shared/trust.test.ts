import { describe, expect, it } from 'vitest'
import { stillCovering } from './trust'

describe('stillCovering', () => {
  const all = ['C:\\code', 'C:\\code\\app', 'C:\\codex', 'C:\\other']

  it('finds the trusted folder above a removed one', () => {
    expect(stillCovering(['c:/code/app'], all, 'win32')).toEqual(['C:\\code'])
  })

  it('is empty when that one is removed too, or only has a similar name', () => {
    expect(stillCovering(['C:\\code', 'C:\\code\\app'], all, 'win32')).toEqual([])
    expect(stillCovering(['C:\\codex'], all, 'win32')).toEqual([])
  })

  it('counts a drive', () => {
    expect(stillCovering(['C:\\code'], ['C:\\', 'C:\\code'], 'win32')).toEqual(['C:\\'])
  })
})
