import { describe, expect, it } from 'vitest'
import { forgetDrafts, getDraft, keepDraft, renameDrafts } from './drafts'

const file = { path: '/x/settings.json', exists: true, text: '{}', version: 'v1' }

describe('drafts', () => {
  it('keeps an edit until it is saved or reverted', () => {
    keepDraft('a', 'settings.json', file, '{"a":1}')
    expect(getDraft('a', 'settings.json')).toEqual({ loaded: file, text: '{"a":1}' })
    expect(getDraft('a', 'CLAUDE.md')).toBeUndefined()
    keepDraft('a', 'settings.json', file, '{}')
    expect(getDraft('a', 'settings.json')).toBeUndefined()
  })

  it('follows a rename, and only of that instance', () => {
    keepDraft('a', 'settings.json', file, '1')
    keepDraft('a-b', 'settings.json', file, '2')
    renameDrafts('a', 'c')
    expect(getDraft('a', 'settings.json')).toBeUndefined()
    expect(getDraft('c', 'settings.json')?.text).toBe('1')
    expect(getDraft('a-b', 'settings.json')?.text).toBe('2')
    forgetDrafts('c')
    expect(getDraft('c', 'settings.json')).toBeUndefined()
    expect(getDraft('a-b', 'settings.json')?.text).toBe('2')
  })
})
