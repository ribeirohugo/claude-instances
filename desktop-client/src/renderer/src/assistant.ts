// What the assistant is told about the app, and how its proposals are shown.
// No UI and no API calls here, to test it.

import { actionCommand, getAction } from '../../shared/actions'
import { INSTANCE_TABS, type AssistantSetting, type Proposal } from '../../shared/assistant'
import { commandFor, MAIN_NAME } from '../../shared/names'
import type { AppSettings, Instance, LoginStatus, PlanUsage, RunningMap, SystemInfo } from '../../shared/types'
import { commandLine, tildePath } from './format'

export interface AppSnapshot {
  /** Where the user is, e.g. `instance/work/settings`. */
  page: string
  system: SystemInfo | null
  settings: AppSettings
  active: Instance[]
  removed: Instance[]
  running: RunningMap
  login: Record<string, LoginStatus>
  usage: Record<string, PlanUsage>
}

/**
 * The state sent with each question. Only what helps to answer it: no emails,
 * organizations, config file contents or sessions, and the home folder as `~`
 * because its path has the user's name.
 */
export function describeApp(s: AppSnapshot, now = new Date()): Record<string, unknown> {
  const { cliPath, ...settings } = s.settings
  const { system } = s
  return {
    time: now.toISOString(),
    page: s.page,
    app: system && {
      version: system.appVersion,
      platform: system.platform,
      windowsTerminalInstalled: system.hasWindowsTerminal
    },
    command: system && {
      found: system.cli.found,
      version: system.cli.version,
      using: system.cli.source,
      installed: system.cli.installed !== null,
      needs: system.cli.installAction,
      launchersFolderOnPath: system.cli.binDirOnPath,
      customPathSet: cliPath !== ''
    },
    claudeCode: system && (system.claude.found ? system.claude.version : 'not installed'),
    settings: { ...settings, defaultCwd: tildePath(settings.defaultCwd, system?.home) },
    instances: s.active.map((i) => {
      const login = s.login[i.name]
      const usage = s.usage[i.name]
      return {
        name: i.name,
        command: commandFor(i.name),
        login: login?.state ?? 'not checked yet',
        plan: login?.plan ?? null,
        runningProcesses: s.running[i.name]?.length ?? 0,
        lastUsed: i.lastUsed,
        sizeBytes: i.sizeBytes,
        ...(i.shares !== null && { loadsMainInstructions: i.shares }),
        ...(usage &&
          usage.limits.length > 0 && {
            planUsage: usage.limits.map((l) => ({
              limit: l.label,
              // Reset since it was read: the percentage is no longer true.
              usedPercent: l.resetsAt !== null && Date.parse(l.resetsAt) <= now.getTime() ? null : l.percent,
              resetsAt: l.resetsAt
            }))
          })
      }
    }),
    removedInstances: s.removed.map((i) => i.name)
  }
}

/** Instances that can answer: those with a login, as far as it is known. */
export function assistantInstances(active: Instance[], login: Record<string, LoginStatus>): string[] {
  return active
    .filter((i) => {
      const state = login[i.name]?.state
      return state === undefined || state === 'unknown' ? i.account !== null : state === 'logged-in'
    })
    .map((i) => i.name)
}

// ---- proposals -------------------------------------------------------------------

const SETTING_LABELS: Record<AssistantSetting, string> = {
  theme: 'Theme',
  terminal: 'Terminal',
  defaultCwd: 'Start folder',
  showBackground: 'Show background commands',
  checkUsage: 'Check plan usage',
  sessionMessage: 'Session message',
  autoStartSession: 'Start sessions automatically (uses a little of the plan)'
}

const VALUE_LABELS: Partial<Record<AssistantSetting, Record<string, string>>> = {
  theme: { system: 'System', light: 'Light', dark: 'Dark' },
  terminal: { auto: 'Automatic', wt: 'Windows Terminal', console: 'Command Prompt' },
  defaultCwd: { '': 'Home folder' }
}

function settingValue(key: AssistantSetting, value: unknown): string {
  if (typeof value === 'boolean') return value ? 'On' : 'Off'
  return VALUE_LABELS[key]?.[String(value)] ?? String(value)
}

export interface ProposalView {
  title: string
  /** What changes, a line each. */
  details: string[]
  /** The command it runs, when there is one. */
  command?: string
  button: string
}

/** A proposal in the app's words, not the assistant's: this is what the user agrees to. */
export function describeProposal(p: Proposal, settings: AppSettings): ProposalView {
  switch (p.kind) {
    case 'settings':
      return {
        title: 'Change settings',
        details: (Object.keys(p.set) as AssistantSetting[]).map(
          (k) => `${SETTING_LABELS[k]}: ${settingValue(k, settings[k])} → ${settingValue(k, p.set[k])}`
        ),
        button: 'Apply'
      }
    case 'open': {
      const pages = { instances: 'Instances', removed: 'Removed', sessions: 'Sessions', settings: 'Settings' }
      const page = p.page === 'instance' ? p.name : pages[p.page]
      const tab = p.page === 'instance' && p.tab ? ` → ${INSTANCE_TABS[p.tab]}` : ''
      return { title: `Go to ${page}${tab}`, details: [], button: 'Open' }
    }
    case 'create': {
      const copy = !p.from ? [] : p.from === MAIN_NAME ? ['--copy-config'] : ['--from', p.from]
      return {
        title: `Create ${p.name}`,
        details: [p.from ? `With a copy of the setup of ${p.from}, without its login` : 'With an empty config'],
        command: commandLine(['create', p.name, ...copy]),
        button: 'Create'
      }
    }
    case 'rename':
      return { title: `Rename ${p.name} to ${p.to}`, details: [], command: commandLine(['rename', p.name, p.to]), button: 'Rename' }
    case 'share':
      return {
        title: p.on ? `Load your main CLAUDE.md in ${p.name}` : `Stop loading your main CLAUDE.md in ${p.name}`,
        details: [],
        command: commandLine([p.on ? 'share' : 'unshare', p.name]),
        button: 'Apply'
      }
    case 'start':
      return { title: `Open ${p.name} in a terminal`, details: [], command: commandFor(p.name), button: 'Open' }
    case 'remove':
      return { title: `Remove ${p.names.join(', ')}`, details: ['Asks you first, and what to delete'], button: 'Review…' }
    case 'action': {
      const action = getAction(p.action)
      return {
        title: `${action?.label ?? p.action}: ${p.name}`,
        details: action ? [action.description] : [],
        command: action && actionCommand(commandFor(p.name), action),
        button: action?.confirm ? 'Review…' : 'Run'
      }
    }
  }
}
