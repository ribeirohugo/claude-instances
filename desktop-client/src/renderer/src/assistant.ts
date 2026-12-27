// What the assistant is told about the app, and how its proposals are shown.
// No UI and no API calls here, to test it.

import { actionCommand, getAction } from '../../shared/actions'
import { INSTANCE_TABS, type AssistantSetting, type AssistantTab, type Proposal } from '../../shared/assistant'
import { LANGUAGES } from '../../shared/languages'
import { commandFor, MAIN_NAME } from '../../shared/names'
import type { AppSettings, Instance, LoginStatus, PlanUsage, RunningMap, SystemInfo } from '../../shared/types'
import { commandLine, tildePath } from './format'
import { language, msg, t } from './i18n'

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
  // Folders are paths, which may have the user's name.
  const { cliPath, instanceFolders, folderRules, ...settings } = s.settings
  const { system } = s
  return {
    time: now.toISOString(),
    page: s.page,
    app: system && {
      version: system.appVersion,
      language: language(),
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
    settings: {
      ...settings,
      defaultCwd: tildePath(settings.defaultCwd, system?.home),
      instancesWithOwnStartFolder: Object.keys(instanceFolders),
      folderRules: folderRules.length
    },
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
  language: msg('Language'),
  theme: msg('Theme'),
  terminal: msg('Terminal'),
  defaultCwd: msg('Start folder'),
  showBackground: msg('Show background commands'),
  checkUsage: msg('Check plan usage'),
  sessionMessage: msg('Session message'),
  autoStartSession: msg('Start sessions automatically (uses a little of the plan)'),
  closeToTray: msg('Keep running in the tray when the window is closed'),
  notifications: msg('Show notifications')
}

const VALUE_LABELS: Partial<Record<AssistantSetting, Record<string, string>>> = {
  language: { system: msg('System'), ...LANGUAGES },
  theme: { system: msg('System'), light: msg('Light'), dark: msg('Dark') },
  terminal: { auto: msg('Automatic'), wt: 'Windows Terminal', console: msg('Command Prompt') },
  defaultCwd: { '': msg('Home folder') }
}

function settingValue(key: AssistantSetting, value: unknown): string {
  if (typeof value === 'boolean') return value ? t('On') : t('Off')
  const label = VALUE_LABELS[key]?.[String(value)]
  return label === undefined ? String(value) : t(label)
}

/** Tabs of an instance's page, as they are called. File names stay as they are. */
const TAB_LABELS: Partial<Record<AssistantTab, string>> = {
  overview: msg('Overview'),
  actions: msg('Actions'),
  sessions: msg('Sessions'),
  compare: msg('Compare'),
  folders: msg('Trusted folders'),
  library: msg('Skills & agents'),
  keybindings: msg('Keybindings'),
  shell: msg('Shell'),
  inspect: msg('Inspect')
}

function tabLabel(tab: AssistantTab): string {
  const label = TAB_LABELS[tab]
  return label ? t(label) : INSTANCE_TABS[tab]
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
        title: t('Change settings'),
        details: (Object.keys(p.set) as AssistantSetting[]).map(
          (k) => `${t(SETTING_LABELS[k])}: ${settingValue(k, settings[k])} → ${settingValue(k, p.set[k])}`
        ),
        button: t('Apply')
      }
    case 'open': {
      const pages = { instances: t('Instances'), projects: t('Projects'), removed: t('Removed'), sessions: t('Sessions'), library: t('Skills & agents'), health: t('Health'), settings: t('Settings') }
      const page = p.page === 'instance' ? p.name : pages[p.page]
      const tab = p.page === 'instance' && p.tab ? ` → ${tabLabel(p.tab)}` : ''
      return { title: t('Go to {page}', { page: page + tab }), details: [], button: t('Open') }
    }
    case 'create': {
      const copy = !p.from ? [] : p.from === MAIN_NAME ? ['--copy-config'] : ['--from', p.from]
      return {
        title: t('Create {name}', { name: p.name }),
        details: [p.from ? t('With a copy of the setup of {name}, without its login', { name: p.from }) : t('With an empty config')],
        command: commandLine(['create', p.name, ...copy]),
        button: t('Create')
      }
    }
    case 'rename':
      return { title: t('Rename {name} to {to}', { name: p.name, to: p.to }), details: [], command: commandLine(['rename', p.name, p.to]), button: t('Rename') }
    case 'share':
      return {
        title: p.on ? t('Load your main CLAUDE.md in {name}', { name: p.name }) : t('Stop loading your main CLAUDE.md in {name}', { name: p.name }),
        details: [],
        command: commandLine([p.on ? 'share' : 'unshare', p.name]),
        button: t('Apply')
      }
    case 'start':
      return { title: t('Open {name} in a terminal', { name: p.name }), details: [], command: commandFor(p.name), button: t('Open') }
    case 'remove':
      return { title: t('Remove {name}', { name: p.names.join(', ') }), details: [t('Asks you first, and what to delete')], button: t('Review…') }
    case 'action': {
      const action = getAction(p.action)
      return {
        title: `${action ? t(action.label) : p.action}: ${p.name}`,
        details: action ? [t(action.description)] : [],
        command: action && actionCommand(commandFor(p.name), action),
        button: action?.confirm ? t('Review…') : t('Run')
      }
    }
  }
}
