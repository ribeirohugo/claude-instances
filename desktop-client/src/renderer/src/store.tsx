// App-wide state: instances, running processes, CLI runs, settings, the
// current page, dialogs and notifications.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type {
  ActivityMap,
  AppAlert,
  AppSettings,
  CliRun,
  CreateOptions,
  DoctorCheck,
  DoctorReport,
  Instance,
  LoginStatus,
  PlanUsage,
  ProjectChange,
  ProjectInfo,
  RunningMap,
  ScheduleRequest,
  StartOptions,
  SystemInfo
} from '../../shared/types'
import { DEFAULT_SETTINGS } from '../../shared/types'
import { actionCommand, getAction, type ActionId } from '../../shared/actions'
import { isRtl, LANGUAGE_IDS, resolveLanguage } from '../../shared/languages'
import { commandFor } from '../../shared/names'
import { otherInstanceFor, startFolder } from '../../shared/projects'
import { api } from './api'
import { waitingText } from './activity'
import { forgetDrafts, renameDrafts } from './drafts'
import { cleanError, untilTime } from './format'
import { setLanguage, t, tm, tn } from './i18n'

export type InstanceTab = 'overview' | 'actions' | 'sessions' | 'compare' | 'folders' | 'library' | 'settings' | 'memory' | 'keybindings' | 'shell' | 'inspect'

export type View =
  | { page: 'instances' }
  | { page: 'instance'; name: string; tab?: InstanceTab }
  | { page: 'projects' }
  | { page: 'removed' }
  | { page: 'sessions' }
  | { page: 'library' }
  | { page: 'health' }
  | { page: 'settings' }

/** The pages the search box filters. From another one, searching goes to the instances. */
const SEARCHED: View['page'][] = ['instances', 'removed', 'sessions', 'projects', 'library']

export type DialogState =
  | { kind: 'create'; from?: string }
  | { kind: 'rename'; name: string }
  | { kind: 'clone'; name: string }
  | { kind: 'delete'; names: string[] }
  | { kind: 'start'; name: string }
  /** Opens an instance in a project, with one of its tasks. */
  | { kind: 'start-project'; id: string; task?: string }
  /** Schedules a prompt in a project, from one of its tasks or a new one. */
  | { kind: 'schedule'; id: string; task?: string }
  | { kind: 'prune' }
  | { kind: 'action'; name: string; action: ActionId }
  /** It is not known whether a 5-hour session is running, because of `reason`. */
  | { kind: 'start-session'; name: string; reason: string }
  /** The folder rules link `folder` to `linked`, not to `name`. */
  | { kind: 'wrong-instance'; name: string; linked: string; folder: string; options: StartOptions }
  | null

export type Severity = 'success' | 'error' | 'info' | 'warning'
export interface Notice {
  id: number
  message: string
  severity: Severity
}

interface Store {
  system: SystemInfo | null
  instances: Instance[] | null
  /** Instances that can be started: main first, then the managed ones. */
  active: Instance[]
  /** Instances claude-instances manages (active without main). */
  managed: Instance[]
  removed: Instance[]
  running: RunningMap
  /** Open sessions by instance, and what they are doing. */
  activity: ActivityMap
  /** Login state per instance name, once checked. */
  login: Record<string, LoginStatus>
  /** Plan usage per instance name, once fetched. */
  usage: Record<string, PlanUsage>
  /** Instances with a recheck in progress. */
  rechecking: Record<string, boolean>
  /** Claude Code actions in progress, keyed `<name>:<action>`. */
  actionsBusy: Record<string, boolean>
  loadError: string | null
  refreshing: boolean
  settings: AppSettings
  runs: CliRun[]
  view: View
  query: string
  consoleOpen: boolean
  assistantOpen: boolean
  dialog: DialogState
  notice: Notice | null
  /** The last report of claude-instances doctor; null until the first one. */
  health: DoctorReport | null
  healthError: string | null
  checkingHealth: boolean
  /** The Projects page; null until loaded. */
  projects: ProjectInfo[] | null

  refresh(): Promise<void>
  refreshSystem(): Promise<void>
  /** Checks an instance's login and usage again now. */
  recheck(name: string): Promise<void>
  updateSettings(patch: Partial<AppSettings>): Promise<void>
  navigate(view: View): void
  setQuery(q: string): void
  setConsoleOpen(open: boolean): void
  setAssistantOpen(open: boolean): void
  openDialog(d: DialogState): void
  closeDialog(): void
  notify(message: string, severity?: Severity): void
  dismissNotice(): void
  clearRuns(): void
  copy(text: string, what?: string): void

  /**
   * Opens an instance in a terminal. When the folder rules link the folder
   * to another instance, it asks first, unless `confirmed`.
   */
  start(name: string, options?: StartOptions, confirmed?: boolean): Promise<boolean>
  /** Changes the projects or their tasks. Returns the list after it, or null when it failed. */
  changeProjects(change: ProjectChange): Promise<ProjectInfo[] | null>
  /** Schedules a prompt in a project. */
  schedulePrompt(id: string, request: ScheduleRequest): Promise<boolean>
  /** Starts a scheduled prompt now. */
  runSchedule(id: string, schedule: string): Promise<void>
  /** Runs claude-instances doctor again. */
  checkHealth(): Promise<void>
  /** Runs the fix of a doctor check (the UI asks first). */
  fixCheck(check: DoctorCheck): Promise<boolean>
  /** Copies items of a sync plan from one instance (or main) into another. */
  syncCopy(from: string, to: string, items: string[]): Promise<boolean>
  /**
   * Runs a Claude Code action for an instance (log out, doctor, ...). Actions
   * that need confirming open their dialog unless `confirmed`.
   */
  runAction(name: string, action: ActionId, confirmed?: boolean): Promise<boolean>
  /**
   * Starts the 5-hour session of an instance's plan with a tiny message,
   * unless one is running. When that cannot be checked it asks first, unless
   * `confirmed`.
   */
  startPlanSession(name: string, confirmed?: boolean): Promise<boolean>
  create(options: CreateOptions, startAfter: boolean): Promise<boolean>
  clone(source: string, name: string): Promise<boolean>
  rename(oldName: string, newName: string): Promise<boolean>
  remove(names: string[], purge: boolean): Promise<boolean>
  restore(name: string): Promise<boolean>
  prune(): Promise<boolean>
  /** Makes an instance load your main ~/.claude/CLAUDE.md, or stop loading it. */
  setShare(name: string, on: boolean): Promise<boolean>
  /** Installs or updates the claude-instances command with the copy bundled with the app. */
  installCli(): Promise<boolean>
  exec(line: string): Promise<CliRun>
}

const StoreContext = createContext<Store | null>(null)

export function useStore(): Store {
  const s = useContext(StoreContext)
  if (!s) throw new Error('useStore outside StoreProvider')
  return s
}

/** Reads the start page from the URL hash, e.g. #instance/work/settings, #removed&console, #instances&create or #instances&assistant. */
function initialView(): { view: View; console: boolean; create: boolean; assistant: boolean } {
  const [path, ...flags] = window.location.hash.replace(/^#/, '').split('&')
  const parts = path.split('/')
  let view: View = { page: 'instances' }
  if (parts[0] === 'projects') view = { page: 'projects' }
  else if (parts[0] === 'removed') view = { page: 'removed' }
  else if (parts[0] === 'settings') view = { page: 'settings' }
  else if (parts[0] === 'sessions') view = { page: 'sessions' }
  else if (parts[0] === 'library') view = { page: 'library' }
  else if (parts[0] === 'health') view = { page: 'health' }
  else if (parts[0] === 'instance' && parts[1]) view = { page: 'instance', name: parts[1], tab: parts[2] as InstanceTab }
  return { view, console: flags.includes('console'), create: flags.includes('create'), assistant: flags.includes('assistant') }
}

function errorText(run: CliRun): string {
  const text = (run.stderr.trim() || run.stdout.trim()).split(/\r?\n/)[0] ?? ''
  return text.replace(/^claude-instances:\s*/, '') || t('Command failed with exit code {code}', { code: run.exitCode ?? '' })
}

const MAX_RUNS = 300
/** Key in `actionsBusy` of starting a 5-hour session: `<name>:start-session`. */
export const START_SESSION = 'start-session'
/** Usage fetched automatically is refreshed when older than this. */
const USAGE_TTL_MS = 5 * 60 * 1000
/** How often the login of running instances is checked (a /login or /logout inside a session). */
const LOGIN_POLL_MS = 60 * 1000

const LANGUAGE_KEY = 'language'

/** The settings until the saved ones arrive, in the language of the last start: the texts must not change at once. */
function initialSettings(): AppSettings {
  const saved = localStorage.getItem(LANGUAGE_KEY)
  return { ...DEFAULT_SETTINGS, language: LANGUAGE_IDS.find((l) => l === saved) ?? 'system' }
}

export function StoreProvider({ children }: { children: ReactNode }): ReactNode {
  const [start0] = useState(initialView)
  const [system, setSystem] = useState<SystemInfo | null>(null)
  const [instances, setInstances] = useState<Instance[] | null>(null)
  const [running, setRunning] = useState<RunningMap>({})
  const [activity, setActivity] = useState<ActivityMap>({})
  const [login, setLogin] = useState<Record<string, LoginStatus>>({})
  const [usage, setUsage] = useState<Record<string, PlanUsage>>({})
  const [rechecking, setRechecking] = useState<Record<string, boolean>>({})
  const usageRef = useRef<Record<string, PlanUsage>>({})
  const runningRef = useRef<RunningMap>({})
  /** Names of the active instances, as last listed. */
  const activeRef = useRef<string[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  // True from the start: the first load begins on mount.
  const [refreshing, setRefreshing] = useState(true)
  const [settings, setSettings] = useState<AppSettings>(initialSettings)
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS)
  // Set before the components draw their texts. They all read the store, so they draw again when it changes.
  const lang = resolveLanguage(settings.language, navigator.languages)
  setLanguage(lang)
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = isRtl(lang) ? 'rtl' : 'ltr'
    localStorage.setItem(LANGUAGE_KEY, settings.language)
  }, [lang, settings.language])
  const [runs, setRuns] = useState<CliRun[]>([])
  const [view, setView] = useState<View>(start0.view)
  const [query, setQuery] = useState('')
  const [consoleOpen, setConsoleOpen] = useState(start0.console)
  const [assistantOpen, setAssistantOpen] = useState(start0.assistant)
  const [dialog, setDialog] = useState<DialogState>(start0.create ? { kind: 'create' } : null)
  const [actionsBusy, setActionsBusy] = useState<Record<string, boolean>>({})
  const [notice, setNotice] = useState<Notice | null>(null)
  const [health, setHealth] = useState<DoctorReport | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [checkingHealth, setCheckingHealth] = useState(false)
  const [projects, setProjects] = useState<ProjectInfo[] | null>(null)
  const noticeId = useRef(0)
  const refreshSeq = useRef(0)

  const notify = useCallback((message: string, severity: Severity = 'info') => {
    setNotice({ id: ++noticeId.current, message, severity })
  }, [])

  const fetchUsage = useCallback(async (name: string) => {
    let u: PlanUsage
    try {
      u = await api.checkUsage(name)
    } catch {
      return
    }
    usageRef.current = { ...usageRef.current, [name]: u }
    setUsage(usageRef.current)
    if (u.rejected) setLogin((prev) => (prev[name] ? { ...prev, [name]: { ...prev[name], state: 'rejected' } } : prev))
  }, [])

  /**
   * Checks the login of the given instances (local, no network), then fetches
   * the plan usage of the logged-in ones when it is missing, stale or forced.
   */
  const checkLogins = useCallback(
    async (names: string[], forceUsage = false) => {
      if (names.length === 0) return
      let result: Record<string, LoginStatus>
      try {
        result = await api.checkLogin(names)
      } catch {
        return
      }
      const fetches: Promise<void>[] = []
      for (const [n, status] of Object.entries(result)) {
        const u = usageRef.current[n]
        if (status.state !== 'logged-in') {
          if (u) {
            usageRef.current = { ...usageRef.current }
            delete usageRef.current[n]
          }
          continue
        }
        // Locally fine, but the server refused it last time: keep saying so until usage is fetched again.
        if (u?.rejected && !forceUsage && Date.now() - u.checkedAt < USAGE_TTL_MS) result[n] = { ...status, state: 'rejected' }
        if (forceUsage || !u || Date.now() - u.checkedAt > USAGE_TTL_MS) fetches.push(fetchUsage(n))
      }
      setUsage(usageRef.current)
      setLogin((prev) => ({ ...prev, ...result }))
      await Promise.all(fetches)
    },
    [fetchUsage]
  )

  const refreshRunning = useCallback(async () => {
    let next: RunningMap
    try {
      next = await api.getRunning()
    } catch {
      return // Keep the last known state.
    }
    // A session that just ended may have logged in or out: check those again.
    const prev = runningRef.current
    runningRef.current = next
    const stopped = Object.keys(prev).filter((n) => prev[n].length > 0 && !(next[n]?.length > 0))
    if (stopped.length > 0) void checkLogins(stopped, true)
    setRunning(next)
  }, [checkLogins])

  const recheck = useCallback(
    async (name: string) => {
      setRechecking((r) => ({ ...r, [name]: true }))
      try {
        await checkLogins([name], true)
      } finally {
        setRechecking((r) => ({ ...r, [name]: false }))
      }
    },
    [checkLogins]
  )

  // The automatic start runs in the main process: show what it changed now,
  // not when the numbers here get old.
  useEffect(
    () =>
      api.onPlanSession((name, started) => {
        if (started) notify(t('Started the 5-hour session of {name}', { name: commandFor(name) }), 'success')
        void checkLogins([name], true)
      }),
    [notify, checkLogins]
  )

  /** Runs claude-instances doctor. State is only set in the promise callbacks. */
  const checkHealth = useCallback(async () => {
    setCheckingHealth(true)
    try {
      setHealth(await api.runDoctor())
      setHealthError(null)
    } catch (err) {
      setHealthError(cleanError(err))
    } finally {
      setCheckingHealth(false)
    }
  }, [])

  /**
   * Loads the instance list. Callers set `refreshing` first; it is cleared here.
   * State is only set in the promise callbacks, never synchronously.
   */
  const loadInstances = useCallback(() => {
    const seq = ++refreshSeq.current
    const latest = (): boolean => seq === refreshSeq.current
    return api
      .listInstances()
      .then(
        (list) => {
          if (!latest()) return
          setInstances(list)
          setLoadError(null)
          void refreshRunning()
          const names = list.filter((i) => !i.removed).map((i) => i.name)
          activeRef.current = names
          void checkHealth()
          void checkLogins(names)
        },
        (err: unknown) => {
          if (!latest()) return
          setLoadError(cleanError(err))
          setInstances((prev) => prev ?? [])
        }
      )
      .finally(() => {
        if (latest()) setRefreshing(false)
      })
  }, [refreshRunning, checkLogins, checkHealth])

  /** Again when the window gets the focus: a branch or a folder may have changed. */
  const loadProjects = useCallback(
    () =>
      api.getProjects().then(setProjects, (err: unknown) => {
        setProjects((prev) => prev ?? [])
        notify(cleanError(err), 'error')
      }),
    [notify]
  )

  const refresh = useCallback(async () => {
    setRefreshing(true)
    void loadProjects()
    await loadInstances()
  }, [loadInstances, loadProjects])

  const refreshSystem = useCallback(async () => {
    setSystem(await api.getSystemInfo(true))
  }, [])

  // Initial load, CLI run stream, and periodic refresh of running state.
  useEffect(() => {
    const off = api.onCliRun((run) =>
      setRuns((prev) => {
        const i = prev.findIndex((r) => r.id === run.id)
        if (i >= 0) {
          const next = prev.slice()
          next[i] = run
          return next
        }
        const next = [...prev, run]
        return next.length > MAX_RUNS ? next.slice(next.length - MAX_RUNS) : next
      })
    )
    const offActivity = api.onActivity(setActivity)
    const offProjects = api.onProjects(() => void loadProjects())
    void api.getActivity().then(setActivity)
    void api.getSettings().then((s) => {
      settingsRef.current = s
      setSettings(s)
    })
    void api.getSystemInfo().then(setSystem)
    void loadProjects()
    void loadInstances() // `refreshing` starts out true.
    return () => {
      off()
      offActivity()
      offProjects()
    }
  }, [loadInstances, loadProjects])

  useEffect(() => {
    const tick = (): void => {
      if (document.visibilityState === 'visible') void refreshRunning()
    }
    const timer = window.setInterval(tick, 8000)
    const loginTimer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      const r = runningRef.current
      void checkLogins(Object.keys(r).filter((n) => r[n].length > 0))
    }, LOGIN_POLL_MS)
    let lastFocus = Date.now()
    const onFocus = (): void => {
      // Pick up changes made with the CLI in a terminal.
      if (Date.now() - lastFocus > 10000) void refresh()
      lastFocus = Date.now()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.clearInterval(loginTimer)
      window.removeEventListener('focus', onFocus)
    }
  }, [refresh, refreshRunning, checkLogins])

  /** Shows saved settings, and reloads what depends on the ones that changed. */
  const applySettings = useCallback(
    async (next: AppSettings) => {
      const before = settingsRef.current
      settingsRef.current = next
      setSettings(next)
      if (next.checkUsage !== before.checkUsage) {
        // Forget usage fetched under the old setting, then check again.
        usageRef.current = {}
        setUsage({})
        await refresh()
      }
      if (next.cliPath !== before.cliPath) {
        await refreshSystem()
        await refresh()
      }
    },
    [refresh, refreshSystem]
  )

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => applySettings(await api.setSettings(patch)),
    [applySettings]
  )

  /** Runs a CLI command that changes instances, then reports and refreshes. */
  const mutate = useCallback(
    async (work: () => Promise<CliRun>, success: string): Promise<boolean> => {
      try {
        const run = await work()
        if (run.exitCode === 0) {
          notify(success, 'success')
          return true
        }
        notify(errorText(run), 'error')
        return false
      } catch (err) {
        notify(cleanError(err), 'error')
        return false
      } finally {
        void refresh()
      }
    },
    [notify, refresh]
  )

  const start = useCallback(
    async (name: string, options: StartOptions = {}, confirmed = false) => {
      const home = system?.home
      if (!confirmed && home) {
        const s = settingsRef.current
        const folder = options.cwd || startFolder(name, s, home)
        const linked = otherInstanceFor(
          folder,
          name,
          // A rule can outlive its instance.
          s.folderRules.filter((r) => activeRef.current.includes(r.instance)),
          home,
          api.platform
        )
        if (linked) {
          setDialog({ kind: 'wrong-instance', name, linked, folder, options })
          return false
        }
      }
      try {
        await api.start(name, options)
        notify(t('Opened {name} in a new terminal', { name: commandFor(name) }), 'success')
        window.setTimeout(() => void refreshRunning(), 4000)
        if (options.project) void loadProjects()
        return true
      } catch (err) {
        notify(cleanError(err), 'error')
        return false
      }
    },
    [notify, refreshRunning, system, loadProjects]
  )

  // Notifications of the main process, in the language of the app. A click shows the instance.
  useEffect(
    () =>
      api.onAlert((a: AppAlert) => {
        let title: string
        let body = ''
        switch (a.kind) {
          case 'usage':
            title = t('{name} used {percent} of its {limit} limit', { name: commandFor(a.name), percent: `${a.percent}%`, limit: tm(a.limit) })
            body = a.resetsAt ? t('It resets {when}.', { when: untilTime(a.resetsAt) }) : ''
            break
          case 'reset':
            title = t('The {limit} limit of {name} has reset', { name: commandFor(a.name), limit: tm(a.limit) })
            break
          case 'login':
            title = t('{name} needs you to log in again', { name: commandFor(a.name) })
            body = a.state === 'expired' ? t('Its login has expired.') : t('The server rejected its login.')
            break
          case 'session':
            title = t('{name} needs you', { name: commandFor(a.name) })
            body = [a.title, waitingText(a.waitingFor)].filter(Boolean).join('\n')
            break
          case 'schedule':
            if (a.outcome === 'started') title = t('Started the scheduled prompt of {project} with {name}', { project: a.project, name: commandFor(a.name) })
            else {
              title = t('The scheduled prompt of {project} did not start', { project: a.project })
              body = a.error ? tm(a.error) : t('The app was not running at its time, or was offline.')
            }
        }
        const n = new Notification(title, { body })
        n.onclick = () => api.showWindow(a.name)
        if (a.kind === 'login') void checkLogins([a.name], true)
      }),
    [checkLogins]
  )

  useEffect(() => api.onShowInstance((name) => setView({ page: 'instance', name })), [])
  useEffect(
    () =>
      api.onOpenInstance((name) => {
        setView({ page: 'instance', name })
        void start(name)
      }),
    [start]
  )

  // The tray menu is drawn by the main process, with these texts.
  useEffect(() => {
    const limits = ['Current session', 'Weekly · all models', 'Weekly · Opus', 'Weekly · Sonnet']
    api.setTrayLabels({
      show: t('Show Claude Instances'),
      open: t('Open in terminal'),
      quit: t('Quit'),
      tooltip: 'Claude Instances',
      limits: Object.fromEntries(limits.map((l) => [l, tm(l)]))
    })
  }, [lang])

  const runAction = useCallback(
    async (name: string, id: ActionId, confirmed = false): Promise<boolean> => {
      const action = getAction(id)
      if (!action) return false
      if (action.confirm && !confirmed) {
        setDialog({ kind: 'action', name, action: id })
        return false
      }
      const key = `${name}:${id}`
      setActionsBusy((b) => ({ ...b, [key]: true }))
      try {
        const run = await api.runAction(name, id)
        if (run.exitCode !== 0) {
          notify(errorText(run), 'error')
          // The full output explains what went wrong.
          if (!action.terminal) setConsoleOpen(true)
          return false
        }
        if (action.terminal) {
          notify(t('Opened {name} in a new terminal', { name: actionCommand(commandFor(name), action) }), 'success')
          window.setTimeout(() => void refreshRunning(), 4000)
        } else if (action.done) {
          notify(`${t(action.done)} (${name})`, 'success')
        }
        if (action.showsOutput) setConsoleOpen(true)
        // A terminal login is picked up when it ends or the app gets focus again.
        if (action.changesLogin && !action.terminal) await recheck(name)
        return true
      } catch (err) {
        notify(cleanError(err), 'error')
        return false
      } finally {
        setActionsBusy((b) => ({ ...b, [key]: false }))
      }
    },
    [notify, recheck, refreshRunning]
  )

  const startPlanSession = useCallback(
    async (name: string, confirmed = false): Promise<boolean> => {
      const key = `${name}:${START_SESSION}`
      setActionsBusy((b) => ({ ...b, [key]: true }))
      try {
        const r = await api.startPlanSession(name, confirmed)
        switch (r.outcome) {
          case 'unknown':
            setDialog({ kind: 'start-session', name, reason: r.reason })
            return false
          case 'failed':
            notify(t('The session was not started: {reason}', { reason: tm(r.reason) }), 'error')
            return false
          case 'running':
            notify(
              r.resetsAt
                ? t('{name} already has a session running, which resets {when}. Nothing was sent.', { name: commandFor(name), when: untilTime(r.resetsAt) })
                : t('{name} already has a session running. Nothing was sent.', { name: commandFor(name) }),
              'info'
            )
            break
          case 'started':
            notify(t('Started the 5-hour session of {name}', { name: commandFor(name) }), 'success')
        }
        await recheck(name)
        return true
      } catch (err) {
        notify((err as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'error')
        return false
      } finally {
        setActionsBusy((b) => ({ ...b, [key]: false }))
      }
    },
    [notify, recheck]
  )

  const store: Store = {
    system,
    instances,
    active: (instances ?? []).filter((i) => !i.removed),
    managed: (instances ?? []).filter((i) => !i.removed && !i.main),
    removed: (instances ?? []).filter((i) => i.removed),
    running,
    activity,
    login,
    usage,
    rechecking,
    actionsBusy,
    loadError,
    refreshing,
    settings,
    runs,
    view,
    query,
    consoleOpen,
    assistantOpen,
    dialog,
    notice,
    health,
    healthError,
    checkingHealth,
    projects,

    refresh,
    refreshSystem,
    recheck,
    updateSettings,
    navigate: (v) => {
      setView(v)
      if (v.page !== 'instances') setQuery('')
    },
    setQuery: (q) => {
      setQuery(q)
      if (q && !SEARCHED.includes(view.page)) setView({ page: 'instances' })
    },
    setConsoleOpen,
    setAssistantOpen,
    openDialog: setDialog,
    closeDialog: () => setDialog(null),
    notify,
    dismissNotice: () => setNotice(null),
    clearRuns: () => setRuns([]),
    copy: (text, what = t('Copied to clipboard')) => {
      void api.copyText(text).then(() => notify(what, 'info'))
    },

    start,
    changeProjects: async (change) => {
      try {
        const list = await api.changeProjects(change)
        setProjects(list)
        return list
      } catch (err) {
        notify(cleanError(err), 'error')
        return null
      }
    },
    schedulePrompt: async (id, request) => {
      try {
        setProjects(await api.schedulePrompt(id, request))
        notify(t('Prompt scheduled'), 'success')
        return true
      } catch (err) {
        notify(cleanError(err), 'error')
        return false
      }
    },
    runSchedule: async (id, schedule) => {
      try {
        const list = await api.runSchedule(id, schedule)
        setProjects(list)
        const name = list.find((p) => p.id === id)?.schedules.find((s) => s.id === schedule)?.launch.instance ?? ''
        notify(t('Opened {name} in a new terminal', { name: commandFor(name) }), 'success')
        window.setTimeout(() => void refreshRunning(), 4000)
      } catch (err) {
        notify(cleanError(err), 'error')
      }
    },
    checkHealth,
    fixCheck: async (check) => {
      const args = check.fixArgs ?? []
      if (args[0] === 'run') {
        await start(args[1], {}, true)
        return true
      }
      const ok = await mutate(() => api.fixDoctor(args), t('Done: {command}', { command: `claude-instances ${args.join(' ')}` }))
      void checkHealth()
      return ok
    },
    syncCopy: (from, to, items) =>
      mutate(() => api.syncCopy(from, to, items), tn(items.length, 'Copied {n} item to {name}', 'Copied {n} items to {name}', { name: to })),
    runAction,
    startPlanSession,
    create: async (options, startAfter) => {
      const ok = await mutate(() => api.create(options), t("Created instance '{name}'", { name: options.name }))
      if (ok && startAfter) await start(options.name)
      return ok
    },
    clone: (source, name) => mutate(() => api.clone(source, name), t("Cloned '{name}' to '{to}'", { name: source, to: name })),
    rename: async (oldName, newName) => {
      const ok = await mutate(() => api.rename(oldName, newName), t("Renamed '{name}' to '{to}'", { name: oldName, to: newName }))
      if (ok) renameDrafts(oldName, newName)
      // Its start folder and folder rules followed it.
      if (ok) await applySettings(await api.getSettings())
      if (ok && view.page === 'instance' && view.name === oldName) setView({ ...view, name: newName })
      return ok
    },
    remove: async (names, purge) => {
      const label = names.map((n) => `'${n}'`).join(', ')
      const ok = await mutate(() => api.remove(names, purge), purge ? t('Deleted {names}', { names: label }) : t('Removed {names}; config kept', { names: label }))
      if (ok && purge) names.forEach(forgetDrafts)
      if (ok && purge && view.page === 'instance' && names.includes(view.name)) setView({ page: 'instances' })
      return ok
    },
    restore: (name) => mutate(() => api.restore(name), t("Restored '{name}'", { name })),
    prune: async () => {
      const ok = await mutate(() => api.prune(), t('Deleted the config folders of removed instances'))
      if (ok && view.page === 'instance') setView({ page: 'removed' })
      return ok
    },
    setShare: (name, on) => {
      const file = '~/.claude/CLAUDE.md'
      return mutate(() => api.setShare(name, on), on ? t("'{name}' now loads your {file}", { name, file }) : t("'{name}' no longer loads your {file}", { name, file }))
    },
    installCli: async () => {
      const update = system?.cli.installAction === 'update'
      const ok = await mutate(() => api.installCli(), update ? t('Updated the claude-instances command') : t('Installed the claude-instances command'))
      await refreshSystem()
      return ok
    },
    exec: async (line) => {
      const run = await api.exec(line)
      if (/^(create|add|new|rename|mv|clone|cp|rm|remove|prune|share|unshare)$/.test(run.args[0] ?? '')) void refresh()
      return run
    }
  }

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
}
