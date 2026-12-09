// App-wide state: instances, running processes, CLI runs, settings, the
// current page, dialogs and notifications.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AppSettings, CliRun, CreateOptions, Instance, RunningMap, StartOptions, SystemInfo } from '../../shared/types'
import { DEFAULT_SETTINGS } from '../../shared/types'
import { api } from './api'

export type InstanceTab = 'overview' | 'settings' | 'memory' | 'keybindings' | 'shell' | 'inspect'

export type View =
  | { page: 'instances' }
  | { page: 'instance'; name: string; tab?: InstanceTab }
  | { page: 'removed' }
  | { page: 'settings' }

export type DialogState =
  | { kind: 'create'; from?: string }
  | { kind: 'rename'; name: string }
  | { kind: 'clone'; name: string }
  | { kind: 'delete'; names: string[] }
  | { kind: 'start'; name: string }
  | { kind: 'prune' }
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
  active: Instance[]
  removed: Instance[]
  running: RunningMap
  loadError: string | null
  refreshing: boolean
  settings: AppSettings
  runs: CliRun[]
  view: View
  query: string
  consoleOpen: boolean
  dialog: DialogState
  notice: Notice | null

  refresh(): Promise<void>
  refreshSystem(): Promise<void>
  updateSettings(patch: Partial<AppSettings>): Promise<void>
  navigate(view: View): void
  setQuery(q: string): void
  setConsoleOpen(open: boolean): void
  openDialog(d: DialogState): void
  closeDialog(): void
  notify(message: string, severity?: Severity): void
  dismissNotice(): void
  clearRuns(): void
  copy(text: string, what?: string): void

  start(name: string, options?: StartOptions): Promise<void>
  create(options: CreateOptions, startAfter: boolean): Promise<boolean>
  clone(source: string, name: string): Promise<boolean>
  rename(oldName: string, newName: string): Promise<boolean>
  remove(names: string[], purge: boolean): Promise<boolean>
  restore(name: string): Promise<boolean>
  prune(): Promise<boolean>
  exec(line: string): Promise<CliRun>
}

const StoreContext = createContext<Store | null>(null)

export function useStore(): Store {
  const s = useContext(StoreContext)
  if (!s) throw new Error('useStore outside StoreProvider')
  return s
}

/** Reads the start page from the URL hash, e.g. #instance/work/settings, #removed&console or #instances&create. */
function initialView(): { view: View; console: boolean; create: boolean } {
  const [path, ...flags] = window.location.hash.replace(/^#/, '').split('&')
  const parts = path.split('/')
  let view: View = { page: 'instances' }
  if (parts[0] === 'removed') view = { page: 'removed' }
  else if (parts[0] === 'settings') view = { page: 'settings' }
  else if (parts[0] === 'instance' && parts[1]) view = { page: 'instance', name: parts[1], tab: parts[2] as InstanceTab }
  return { view, console: flags.includes('console'), create: flags.includes('create') }
}

function errorText(run: CliRun): string {
  const text = (run.stderr.trim() || run.stdout.trim()).split(/\r?\n/)[0] ?? ''
  return text.replace(/^claude-instances:\s*/, '') || `Command failed with exit code ${run.exitCode}`
}

const MAX_RUNS = 300

export function StoreProvider({ children }: { children: ReactNode }): ReactNode {
  const start0 = useMemo(initialView, [])
  const [system, setSystem] = useState<SystemInfo | null>(null)
  const [instances, setInstances] = useState<Instance[] | null>(null)
  const [running, setRunning] = useState<RunningMap>({})
  const [loadError, setLoadError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [runs, setRuns] = useState<CliRun[]>([])
  const [view, setView] = useState<View>(start0.view)
  const [query, setQuery] = useState('')
  const [consoleOpen, setConsoleOpen] = useState(start0.console)
  const [dialog, setDialog] = useState<DialogState>(start0.create ? { kind: 'create' } : null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const noticeId = useRef(0)
  const refreshSeq = useRef(0)

  const notify = useCallback((message: string, severity: Severity = 'info') => {
    setNotice({ id: ++noticeId.current, message, severity })
  }, [])

  const refreshRunning = useCallback(async () => {
    try {
      setRunning(await api.getRunning())
    } catch {
      // Keep the last known state.
    }
  }, [])

  const refresh = useCallback(async () => {
    const seq = ++refreshSeq.current
    setRefreshing(true)
    try {
      const list = await api.listInstances()
      if (seq !== refreshSeq.current) return
      setInstances(list)
      setLoadError(null)
      void refreshRunning()
    } catch (err) {
      if (seq !== refreshSeq.current) return
      setLoadError((err as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
      setInstances((prev) => prev ?? [])
    } finally {
      if (seq === refreshSeq.current) setRefreshing(false)
    }
  }, [refreshRunning])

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
    void api.getSettings().then(setSettings)
    void api.getSystemInfo().then(setSystem)
    void refresh()
    return off
  }, [refresh])

  useEffect(() => {
    const tick = (): void => {
      if (document.visibilityState === 'visible') void refreshRunning()
    }
    const timer = window.setInterval(tick, 8000)
    let lastFocus = Date.now()
    const onFocus = (): void => {
      // Pick up changes made with the CLI in a terminal.
      if (Date.now() - lastFocus > 10000) void refresh()
      lastFocus = Date.now()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [refresh, refreshRunning])

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const next = await api.setSettings(patch)
      setSettings(next)
      if (patch.cliPath !== undefined) {
        await refreshSystem()
        await refresh()
      }
    },
    [refresh, refreshSystem]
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
        notify((err as Error).message, 'error')
        return false
      } finally {
        void refresh()
      }
    },
    [notify, refresh]
  )

  const start = useCallback(
    async (name: string, options?: StartOptions) => {
      try {
        await api.start(name, options)
        notify(`Opened claude-${name} in a new terminal`, 'success')
        window.setTimeout(() => void refreshRunning(), 4000)
      } catch (err) {
        notify((err as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'error')
      }
    },
    [notify, refreshRunning]
  )

  const store: Store = {
    system,
    instances,
    active: (instances ?? []).filter((i) => !i.removed),
    removed: (instances ?? []).filter((i) => i.removed),
    running,
    loadError,
    refreshing,
    settings,
    runs,
    view,
    query,
    consoleOpen,
    dialog,
    notice,

    refresh,
    refreshSystem,
    updateSettings,
    navigate: (v) => {
      setView(v)
      if (v.page !== 'instances') setQuery('')
    },
    setQuery: (q) => {
      setQuery(q)
      if (q && view.page !== 'instances' && view.page !== 'removed') setView({ page: 'instances' })
    },
    setConsoleOpen,
    openDialog: setDialog,
    closeDialog: () => setDialog(null),
    notify,
    dismissNotice: () => setNotice(null),
    clearRuns: () => setRuns([]),
    copy: (text, what = 'Copied to clipboard') => {
      void api.copyText(text).then(() => notify(what, 'info'))
    },

    start,
    create: async (options, startAfter) => {
      const ok = await mutate(() => api.create(options), `Created instance '${options.name}'`)
      if (ok && startAfter) await start(options.name)
      return ok
    },
    clone: (source, name) => mutate(() => api.clone(source, name), `Cloned '${source}' to '${name}'`),
    rename: async (oldName, newName) => {
      const ok = await mutate(() => api.rename(oldName, newName), `Renamed '${oldName}' to '${newName}'`)
      if (ok && view.page === 'instance' && view.name === oldName) setView({ ...view, name: newName })
      return ok
    },
    remove: async (names, purge) => {
      const label = names.length === 1 ? `'${names[0]}'` : `${names.length} instances`
      const ok = await mutate(() => api.remove(names, purge), purge ? `Deleted ${label}` : `Removed ${label}; config kept`)
      if (ok && purge && view.page === 'instance' && names.includes(view.name)) setView({ page: 'instances' })
      return ok
    },
    restore: (name) => mutate(() => api.restore(name), `Restored '${name}'`),
    prune: async () => {
      const ok = await mutate(() => api.prune(), 'Deleted the config folders of removed instances')
      if (ok && view.page === 'instance') setView({ page: 'removed' })
      return ok
    },
    exec: async (line) => {
      const run = await api.exec(line)
      if (/^(create|add|new|rename|mv|clone|cp|rm|remove|prune)$/.test(run.args[0] ?? '')) void refresh()
      return run
    }
  }

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
}
