import { describe, expect, it } from 'vitest'
import { libraryNameProblem, parseLibraryFile } from './library'

describe('parseLibraryFile', () => {
  it('knows the three kinds and their ids', () => {
    expect(parseLibraryFile('skills/review/SKILL.md')).toEqual({ kind: 'skill', id: 'review' })
    expect(parseLibraryFile('agents/team/triage.md')).toEqual({ kind: 'agent', id: 'team:triage' })
    expect(parseLibraryFile('commands/git/sync.md')).toEqual({ kind: 'command', id: 'git:sync' })
  })

  it('refuses every other path', () => {
    const bad = [
      '', 'settings.json', '.credentials.json', 'skills/SKILL.md', 'skills/a/b/SKILL.md', 'skills/a/notes.md', 'skills/../SKILL.md',
      'agents/../CLAUDE.md', 'agents/../../x.md', 'agents/..\\..\\x.md', 'agents/.hidden.md', 'agents/.md', 'agents//a.md', '/agents/a.md',
      'agents/C:a.md', 'agents/a.json', 'agents/a.md\0.json', 'projects/a.md', 'skills/.trash/SKILL.md', 3, null, undefined
    ]
    for (const file of bad) expect(parseLibraryFile(file), String(file)).toBeNull()
  })
})

describe('libraryNameProblem', () => {
  it('takes names that are safe as a file', () => {
    expect(libraryNameProblem('code-review2')).toBeNull()
    for (const bad of ['', 'Review', 'a b', '../x', '-a', 'a:b', 'a'.repeat(65)]) expect(libraryNameProblem(bad), bad).not.toBeNull()
  })
})
