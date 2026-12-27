import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, net, shell } from 'electron'
import { existsSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchArgs, NO_LAUNCH_OPTIONS, promptArgs, taskPrompt } from '../shared/launch'
import { parseLibraryFile } from '../shared/library'
import { commandFor, isInstanceOrMain, isSessionId, isValidName, MAIN_NAME } from '../shared/names'
import { otherInstanceFor, renameInSettings, startFolder } from '../shared/projects'
import {
  CONFIG_FILES,
  type AppSettings,
  type CreateOptions,
  type EnvShell,
  type LoginStatus,
  type PickFileLabels,
  type PlanUsage,
  type Project,
  type ProjectChange,
  type ProjectInfo,
  type ProjectLaunch,
  type ScheduleRequest,
  type SessionQuery,
  type StartOptions,
  type StartSessionResult,
  type SystemInfo,
  type TrayLabels
} from '../shared/types'
import { checkLogin, checkUsage, usageOff } from './account'
import { runAction } from './actions'
import { Activity, listOpenSessions } from './activity'
import { Assistant } from './assistant'
import { Cli, claudeVersion, splitArgs } from './cli'
import { readConfig, saveConfig } from './configFiles'
import { checkFixArgs, isSyncItem } from './health'
import { assertOwnFolder, createItem, deleteItem, readLibrary, setItemState } from './library'
import { Monitor } from './monitor'
import { binDir, configDir, home, isMac, isWindows, launcherPath } from './paths'
import { AutoSessions, freshUsage, startPlanSession } from './planSession'
import { getRunning, stopProcessWorker } from './processes'
import { describeProjects, ProjectsStore, readLaunch, scanProjects } from './projects'
import { RecentFolders } from './recentFolders'
import { Schedules, scheduleTime } from './schedules'
import { SettingsStore } from './settings'
import { hasWindowsTerminal, openTerminal } from './terminal'
import { AppTray } from './tray'
import { trustedFolders, trustedPaths, untrustFolders } from './trust'
import trayIcon from '../../build/icon.png?asset'

const HEADER_HEIGHT = 48

let win: BrowserWindow | null = null
/** The app is quitting: the window really closes, even with the tray on. */
let quitting = false
const settings = new SettingsStore(join(app.getPath('userData'), 'settings.json'))
const recentFolders = new RecentFolders(join(app.getPath('userData'), 'recent-folders.json'))
const projects = new ProjectsStore(join(app.getPath('userData'), 'projects.json'))

// The claude-instances program ships with the app (see electron-builder.yml).
// In development it is the one 'npm run build:core' puts in core-bin/.
const bundledDir = app.isPackaged ? join(process.resourcesPath, 'core') : join(app.getAppPath(), 'core-bin')

const cli = new Cli({
  bundledDir,
  customPath: () => settings.get().cliPath,
  onRun: (run) => {
    if (win && !win.isDestroyed()) win.webContents.send('cli:run', run)
  }
})

let knownNames: string[] = []
/** The instances in the last list, main included. */
let activeNames: string[] = []

/** Checked here, not only in the UI: with the setting off, no token is read and nothing is sent. */
const readUsage = async (name: string): Promise<PlanUsage> => {
  if (!settings.get().checkUsage) return usageOff()
  const u = await checkUsage(name)
  monitor.observeUsage(name, u)
  return u
}

/** Shows the window, or opens it again, and with a name that instance's page. */
function showWindow(name?: string, channel: 'app:showInstance' | 'app:openInstance' = 'app:showInstance'): void {
  if (!win || win.isDestroyed()) createWindow()
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  if (name && isInstanceOrMain(name)) {
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => win?.webContents.send(channel, name))
    else win.webContents.send(channel, name)
  }
}

/** Opens an instance from the tray. When the folder rules link its folder to another one, or it fails, the window takes over. */
async function openFromTray(name: string): Promise<void> {
  const s = settings.get()
  const rules = s.folderRules.filter((r) => activeNames.includes(r.instance))
  if (otherInstanceFor(startFolder(name, s, home), name, rules, home, process.platform)) return showWindow(name, 'app:openInstance')
  await startInstance(name).catch(() => showWindow(name, 'app:openInstance'))
}

const tray = new AppTray({
  iconPath: trayIcon,
  names: () => activeNames,
  usage: (name) => monitor.usage(name),
  show: () => showWindow(),
  open: (name) => void openFromTray(name),
  quit: () => {
    quitting = true
    app.quit()
  }
})

const monitor = new Monitor({
  settings: () => settings.get(),
  names: () => activeNames,
  refreshNames: async () => {
    const list = await cli.list()
    setNames(list.filter((i) => !i.removed && !i.main).map((i) => i.name), list.filter((i) => !i.removed).map((i) => i.name))
  },
  checkLogin: (name) => checkLogin(name),
  readUsage,
  online: () => net.isOnline(),
  onAlert: (alert) => {
    if (win && !win.isDestroyed()) win.webContents.send('app:alert', alert)
  },
  onUsage: () => tray.update()
})

const activity = new Activity({
  names: () => activeNames,
  list: listOpenSessions,
  visible: () => win !== null && !win.isDestroyed() && win.isVisible() && !win.isMinimized(),
  notifications: () => settings.get().notifications,
  onChange: (map) => {
    if (win && !win.isDestroyed()) win.webContents.send('sessions:activity', map)
  },
  onAlert: (alert) => {
    if (win && !win.isDestroyed()) win.webContents.send('app:alert', alert)
  }
})

function setNames(known: string[], active: string[]): void {
  knownNames = known
  activeNames = active
  monitor.keep(active)
  activity.keep(active)
  tray.update()
}

const startSession = (name: string, force: boolean): Promise<StartSessionResult> =>
  startPlanSession(cli, name, { force, message: settings.get().sessionMessage, readUsage })

const autoSessions = new AutoSessions({
  settings: () => settings.get(),
  names: () => activeNames,
  start: (name) => startSession(name, false),
  online: () => net.isOnline(),
  onSession: (name, started) => {
    if (win && !win.isDestroyed()) win.webContents.send('account:planSession', name, started)
  }
})

const schedules = new Schedules({
  projects,
  names: () => activeNames,
  online: () => net.isOnline(),
  open: (project, s) => openInProject(project, s.launch, s.args, s.text, s.task),
  onAlert: (alert) => {
    if (settings.get().notifications && win && !win.isDestroyed()) win.webContents.send('app:alert', alert)
  },
  onChange: () => {
    if (win && !win.isDestroyed()) win.webContents.send('projects:changed')
  }
})

const assistant = new Assistant({
  cli,
  dir: join(app.getPath('userData'), 'assistant'),
  context: () => ({ active: activeNames, settings: settings.get(), isDir }),
  onText: (text) => {
    if (win && !win.isDestroyed()) win.webContents.send('assistant:text', text)
  }
})
let systemInfo: Promise<SystemInfo> | null = null

async function loadSystemInfo(): Promise<SystemInfo> {
  const info = await cli.info(true)
  const loc = info.location
  return Promise.all([loc ? cli.version() : Promise.resolve(null), claudeVersion()]).then(([version, claude]) => ({
    platform: process.platform,
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
    home,
    binDir,
    cli: {
      found: loc !== null,
      source: loc?.source ?? 'none',
      path: loc?.path ?? null,
      version,
      installed: info.status?.installed ?? null,
      installAction: info.installAction,
      binDirOnPath: info.status?.binDirOnPath ?? true,
      error: loc
        ? version
          ? null
          : 'claude-instances was found but did not run'
        : settings.get().cliPath
          ? `File not found: ${settings.get().cliPath}`
          : 'claude-instances is not installed'
    },
    claude: { found: claude !== null, version: claude },
    hasWindowsTerminal: hasWindowsTerminal()
  }))
}

/** A managed instance: the only kind the app may create, rename or remove. */
function assertName(name: unknown): string {
  if (name === MAIN_NAME) throw new Error(`'${MAIN_NAME}' is your main Claude Code; claude-instances does not change or remove it`)
  if (typeof name !== 'string' || !isValidName(name)) throw new Error(`Invalid instance name: ${String(name)}`)
  return name
}

/** A managed instance or main: for starting, checking and reading it. */
function assertTarget(name: unknown): string {
  if (typeof name !== 'string' || !isInstanceOrMain(name)) throw new Error(`Invalid instance name: ${String(name)}`)
  return name
}

/** The text of a skill, agent or command, not one of the config files. */
function isLibraryFile(file: unknown): file is string {
  return parseLibraryFile(file) !== null
}

/** Path of a file the app may edit: a config file of the instance, or one of its skills, agents and commands. */
function configFile(name: unknown, file: unknown): string {
  const known = isLibraryFile(file) ? file : CONFIG_FILES.find((f) => f === file)
  if (!known) throw new Error(`Not an editable file: ${String(file)}`)
  return join(configDir(assertTarget(name)), known)
}

function assertSessionId(id: unknown): string {
  if (typeof id !== 'string' || !isSessionId(id)) throw new Error(`Invalid session id: ${String(id)}`)
  return id
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

/** Changes settings and applies them where they matter in this process. */
function applySettings(patch: Partial<AppSettings>): AppSettings {
  const before = settings.get()
  const next = settings.update(patch)
  nativeTheme.themeSource = next.theme
  if (next.cliPath !== before.cliPath) systemInfo = null
  if ((next.autoStartSession && !before.autoStartSession) || (next.checkUsage && !before.checkUsage)) autoSessions.reset()
  if (next.closeToTray !== before.closeToTray) tray.set(next.closeToTray)
  if (!next.checkUsage && before.checkUsage) monitor.clearUsage()
  // Just turned on: fill the tray now, not in a minute.
  if ((next.closeToTray && !before.closeToTray) || (next.notifications && !before.notifications)) void monitor.tick()
  return next
}

/** Opens an instance in a project, with a first message when there is one. */
async function openInProject(project: Project, launch: ProjectLaunch, args: string, text: string | null, task: string | null): Promise<void> {
  // Never in another folder instead: the task is for this one.
  if (!isDir(project.path)) throw new Error(`Folder not found: ${project.path}`)
  const name = launch.instance
  await openTerminal({
    name,
    title: commandFor(name),
    launcher: launcherPath(name),
    cwd: project.path,
    args: launchArgs({ ...NO_LAUNCH_OPTIONS, model: launch.model, effort: launch.effort }, args),
    prompt: text === null ? [] : promptArgs(taskPrompt(text, process.platform)),
    preference: settings.get().terminal
  })
  recentFolders.add(project.path, name)
  try {
    projects.opened(project.id, launch, task ?? undefined)
  } catch {
    // It is open. Not remembering with what is no reason to say it failed.
  }
}

/** Opens an instance in a project of the Projects page, with one of its tasks when the options have it. */
async function startInProject(name: string, args: string, options: NonNullable<StartOptions['project']>): Promise<void> {
  const project = projects.find(options.id)
  const task = options.task === undefined ? null : project.tasks.find((t) => t.id === options.task)
  if (task === undefined) throw new Error('This task is no longer on the list')
  // Checked: they become arguments.
  const launch = readLaunch({ instance: name, model: options.model, effort: options.effort })!
  await openInProject(project, launch, args, task?.text ?? null, task?.id ?? null)
}

async function startInstance(name: string, options: StartOptions = {}): Promise<void> {
  if (options.project) return startInProject(name, (options.args ?? '').trim(), options.project)
  const s = settings.get()
  const cwd = [options.cwd, s.instanceFolders[name], s.defaultCwd, home].find((d): d is string => !!d && isDir(d)) ?? home
  if (cwd !== home) recentFolders.add(cwd, name)
  await openTerminal({
    name,
    title: commandFor(name),
    launcher: launcherPath(name),
    cwd,
    args: (options.args ?? '').trim(),
    preference: s.terminal
  })
}

function registerIpc(): void {
  ipcMain.handle('system:info', (_e, refresh: boolean) => {
    if (refresh || !systemInfo) systemInfo = loadSystemInfo()
    return systemInfo
  })

  ipcMain.handle('instances:list', async () => {
    const list = await cli.list()
    setNames(list.filter((i) => !i.removed && !i.main).map((i) => i.name), list.filter((i) => !i.removed).map((i) => i.name))
    // The first list comes right after the app opens: do not wait for the timer.
    void autoSessions.tick()
    void schedules.tick()
    return list
  })

  ipcMain.handle('instances:running', async () => {
    const running = await getRunning(knownNames)
    // One that just started has sessions to look at: do not wait for its turn.
    void activity.started(Object.keys(running).filter((n) => running[n].length > 0))
    return running
  })

  ipcMain.handle('sessions:activity', () => activity.get())

  ipcMain.handle('account:login', async (_e, names: string[]) => {
    const valid = [...new Set((Array.isArray(names) ? names : []).map(assertTarget))]
    const result: Record<string, LoginStatus> = {}
    // Each check starts claude (a few hundred ms); a few at a time.
    let next = 0
    const worker = async (): Promise<void> => {
      while (next < valid.length) {
        const n = valid[next++]
        result[n] = await checkLogin(n)
        monitor.observeLogin(n, result[n])
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, valid.length) }, worker))
    return result
  })

  ipcMain.handle('account:usage', (_e, name: string) => readUsage(assertTarget(name)))

  ipcMain.handle('account:startSession', (_e, name: string, force: unknown) => startSession(assertTarget(name), force === true))

  ipcMain.handle('instances:create', (_e, o: CreateOptions) => {
    const args = ['create', assertName(o.name)]
    if (o.source.kind === 'main') args.push('--copy-config')
    if (o.source.kind === 'instance') args.push('--from', assertTarget(o.source.name))
    if (!o.badge) args.push('--no-badge')
    if (o.share === false) args.push('--no-share')
    return cli.mutate(args)
  })

  ipcMain.handle('instances:clone', (_e, source: string, name: string) =>
    cli.mutate(['clone', assertTarget(source), assertName(name)])
  )

  ipcMain.handle('instances:rename', async (_e, oldName: string, newName: string) => {
    const from = assertName(oldName)
    const to = assertName(newName)
    const run = await cli.mutate(['rename', from, to])
    if (run.exitCode === 0) {
      // Its start folder, folder rules and recent folders follow it.
      applySettings(renameInSettings(settings.get(), from, to))
      recentFolders.rename(from, to)
      projects.renameInstance(from, to)
    }
    return run
  })

  ipcMain.handle('instances:remove', (_e, names: string[], purge: boolean) => {
    // The app asks for confirmation itself, so the CLI must not prompt.
    const args = ['rm', ...names.map(assertName)]
    if (purge) args.push('--purge', '--yes')
    return cli.mutate(args)
  })

  // Recreating the launchers of a removed instance brings it back with its
  // kept config folder (login, history and settings included).
  ipcMain.handle('instances:restore', (_e, name: string) => cli.mutate(['create', assertName(name)]))

  ipcMain.handle('instances:prune', () => cli.mutate(['prune', '--yes']))

  ipcMain.handle('instances:share', (_e, name: string, on: boolean) => cli.mutate([on === true ? 'share' : 'unshare', assertName(name)]))

  ipcMain.handle('instances:env', async (_e, name: string, shellName: EnvShell) => {
    const r = await cli.run(['env', assertTarget(name), '--shell', shellName], true)
    return r.exitCode === 0 ? r.stdout.trim() : ''
  })

  ipcMain.handle('instances:start', (_e, name: string, options?: StartOptions) => startInstance(assertTarget(name), options))

  // Claude Code commands for one instance (log out, doctor, ...). The id picks
  // the arguments from a fixed list; nothing else is passed to claude.
  ipcMain.handle('instances:action', (_e, name: string, id: unknown) =>
    runAction(cli, assertTarget(name), id, (n, args) => startInstance(n, { args }))
  )

  ipcMain.handle('sessions:list', (_e, q: SessionQuery) => {
    const query: SessionQuery = {}
    if (q?.instance) query.instance = assertTarget(q.instance)
    const search = typeof q?.search === 'string' ? q.search.trim().slice(0, 200) : ''
    if (search) query.search = search
    return cli.sessions(query)
  })

  ipcMain.handle('sessions:read', (_e, name: string, id: string) => cli.transcript(assertTarget(name), assertSessionId(id)))

  // Continues a session in a terminal: claude --resume must run in the folder
  // the session ran in, which is where Claude Code looks for it.
  ipcMain.handle('sessions:resume', async (_e, name: string, id: string, cwd: string, fork: boolean) => {
    const target = assertTarget(name)
    const args = `--resume ${assertSessionId(id)}${fork === true ? ' --fork-session' : ''}`
    if (typeof cwd !== 'string' || !isDir(cwd)) throw new Error(`The folder this session ran in no longer exists: ${String(cwd)}`)
    await openTerminal({ name: target, title: commandFor(target), launcher: launcherPath(target), cwd, args, preference: settings.get().terminal })
    recentFolders.add(cwd, target)
  })

  // The app asks for confirmation itself, so the CLI must not prompt.
  ipcMain.handle('sessions:delete', (_e, name: string, ids: string[]) => {
    const list = (Array.isArray(ids) ? ids : []).map(assertSessionId)
    if (list.length === 0) throw new Error('No sessions to delete')
    return cli.mutate(['sessions', 'rm', assertTarget(name), ...list, '--yes'])
  })

  // Only ever runs Claude Code without tools; what it proposes comes back
  // checked, and the UI does it through the handlers above and below.
  ipcMain.handle('assistant:ask', (_e, request: unknown) => assistant.ask(request))
  ipcMain.handle('assistant:stop', () => assistant.stop())

  ipcMain.handle('cli:install', async () => {
    const run = await cli.install()
    systemInfo = null
    return run
  })

  ipcMain.handle('cli:exec', async (_e, line: string) => {
    const args = splitArgs(String(line))
    if (/^claude-instances?(\.exe|\.cmd)?$/i.test(args[0] ?? '')) args.shift()
    if (args.length === 0) args.push('help')
    if (args[0] === 'run' || args[0] === 'start') {
      // An interactive Claude Code session needs a real terminal.
      const name = args[1] ?? ''
      try {
        await startInstance(assertTarget(name), { args: args.slice(2).join(' ') })
        return cli.note(args, `Opened ${commandFor(name)} in a new terminal window.\n`)
      } catch (err) {
        return cli.note(args, '', `claude-instances: ${(err as Error).message}\n`, 1)
      }
    }
    if ((args[0] === 'rm' || args[0] === 'remove') && args.includes('--purge') && !args.some((a) => a === '-y' || a === '--yes')) {
      return cli.note(args, '', 'claude-instances: this panel cannot answer prompts; add --yes to confirm deleting the config folder\n', 1)
    }
    const sessionCmd = ['session', 'sessions', 'history'].includes(args[0]) ? args[1] : undefined
    if (sessionCmd === 'resume' || sessionCmd === 'continue' || sessionCmd === 'open') {
      return cli.note(args, '', 'claude-instances: a session needs a real terminal; use Continue on the Sessions page\n', 1)
    }
    if ((sessionCmd === 'rm' || sessionCmd === 'remove' || sessionCmd === 'delete') && !args.some((a) => a === '-y' || a === '--yes')) {
      return cli.note(args, '', 'claude-instances: this panel cannot answer prompts; add --yes to confirm deleting the sessions\n', 1)
    }
    if (args[0] === 'prune' && !args.some((a) => a === '-y' || a === '--yes')) {
      return cli.note(args, '', 'claude-instances: this panel cannot answer prompts; use "prune --yes" (or the Prune button)\n', 1)
    }
    return cli.mutate(args)
  })

  ipcMain.handle('config:read', (_e, name: string, file: string) => readConfig(configFile(name, file)))

  ipcMain.handle('config:write', async (_e, name: string, file: string, text: string, base: unknown) => {
    const path = configFile(name, file)
    if (isLibraryFile(file)) await assertOwnFolder(name, file)
    return saveConfig(path, String(text), typeof base === 'string' ? base : null)
  })

  ipcMain.handle('library:get', (_e, name: string) => readLibrary(assertTarget(name)))

  ipcMain.handle('library:create', (_e, name: string, kind: unknown, label: unknown, description: unknown) =>
    createItem(assertTarget(name), kind, label, description)
  )

  ipcMain.handle('library:state', (_e, name: string, file: unknown, state: unknown) => setItemState(assertTarget(name), file, state))

  ipcMain.handle('library:delete', (_e, name: string, file: unknown) => deleteItem(assertTarget(name), file, (path) => shell.trashItem(path)))

  ipcMain.handle('shell:openPath', async (_e, path: string) => {
    const err = await shell.openPath(String(path))
    if (err) throw new Error(err)
  })

  ipcMain.handle('shell:openConfigFile', async (_e, name: string, file: string) => {
    const path = configFile(name, file)
    // A deleted skill does not come back as an empty file.
    if (isLibraryFile(file) && !existsSync(path)) throw new Error(`File not found: ${path}`)
    if (!existsSync(path)) writeFileSync(path, file.endsWith('.json') ? '{\n}\n' : '', 'utf8')
    const err = await shell.openPath(path)
    if (err) throw new Error(err)
  })

  ipcMain.handle('shell:openExternal', (_e, url: string) => {
    if (/^https:\/\//i.test(String(url))) return shell.openExternal(String(url))
    return undefined
  })

  ipcMain.handle('dialog:pickFolder', async (_e, defaultPath?: string) => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory'], defaultPath: defaultPath || home })
    return r.canceled ? null : (r.filePaths[0] ?? null)
  })

  ipcMain.handle('dialog:pickFile', async (_e, labels: PickFileLabels) => {
    const filters = isWindows
      ? [{ name: String(labels.program), extensions: ['ps1', 'cmd'] }, { name: String(labels.all), extensions: ['*'] }]
      : []
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], defaultPath: binDir, filters })
    return r.canceled ? null : (r.filePaths[0] ?? null)
  })

  ipcMain.handle('clipboard:write', (_e, text: string) => clipboard.writeText(String(text)))

  ipcMain.handle('settings:get', () => settings.get())

  ipcMain.handle('settings:set', (_e, patch: Partial<AppSettings>) => applySettings(patch))

  ipcMain.handle('folders:recent', () => recentFolders.get())
  ipcMain.handle('folders:clearRecent', () => recentFolders.clear())

  ipcMain.handle('doctor:run', () => cli.doctor())

  // Only fixes from a fixed list (see health.ts); the UI asks first.
  ipcMain.handle('doctor:fix', async (_e, args: unknown) => {
    const fix = checkFixArgs(args)
    if (fix[0] !== 'run') return cli.mutate(fix)
    try {
      await startInstance(fix[1])
      return cli.note(fix, `Opened ${commandFor(fix[1])} in a new terminal window.\n`)
    } catch (err) {
      return cli.note(fix, '', `claude-instances: ${(err as Error).message}\n`, 1)
    }
  })

  ipcMain.handle('sync:plan', (_e, from: string, to: string) => cli.syncPlan(assertTarget(from), assertName(to)))

  ipcMain.handle('sync:copy', (_e, from: string, to: string, items: unknown) => {
    const list = Array.isArray(items) ? items : []
    if (list.length === 0 || !list.every(isSyncItem)) throw new Error('Nothing valid to copy')
    return cli.mutate(['sync', assertTarget(from), assertName(to), ...list])
  })

  ipcMain.handle('trust:list', (_e, name: string) => trustedFolders(assertTarget(name)))

  // Looked up now, not taken from the UI: a running Claude Code writes this
  // file too, from what it has in memory.
  ipcMain.handle('trust:remove', async (_e, name: string, folders: unknown) => {
    const target = assertTarget(name)
    if ((await getRunning(knownNames))[target]?.length) {
      throw new Error(`Close ${commandFor(target)} first. While it runs it writes the same file, which could undo the change.`)
    }
    return untrustFolders(target, folders)
  })

  ipcMain.handle('projects:list', () => describeProjects(projects.get()))

  ipcMain.handle('projects:change', (_e, change: ProjectChange): Promise<ProjectInfo[]> => {
    projects.change(change)
    return describeProjects(projects.get())
  })

  ipcMain.handle('projects:schedule', async (_e, id: unknown, request: ScheduleRequest): Promise<ProjectInfo[]> => {
    const name = assertTarget(request?.instance)
    const at = await scheduleTime(request.when, request.at, () => freshUsage(cli, name, readUsage))
    projects.schedule(String(id), request, at)
    void schedules.tick()
    return describeProjects(projects.get())
  })

  ipcMain.handle('projects:runSchedule', async (_e, id: unknown, schedule: unknown): Promise<ProjectInfo[]> => {
    await schedules.run(String(id), String(schedule))
    return describeProjects(projects.get())
  })

  ipcMain.handle('projects:scan', (_e, folder?: unknown) =>
    scanProjects(typeof folder === 'string' && folder ? folder : null, activeNames, trustedPaths, projects.get())
  )

  ipcMain.on('tray:labels', (_e, labels: TrayLabels) => {
    if (labels && typeof labels === 'object') {
      const text = (v: unknown, fallback: string): string => (typeof v === 'string' && v ? v.slice(0, 100) : fallback)
      tray.setLabels({
        show: text(labels.show, 'Show Claude Instances'),
        open: text(labels.open, 'Open in terminal'),
        quit: text(labels.quit, 'Quit'),
        tooltip: text(labels.tooltip, 'Claude Instances'),
        limits: Object.fromEntries(Object.entries(labels.limits ?? {}).filter(([, v]) => typeof v === 'string' && v))
      })
    }
  })

  ipcMain.on('window:show', (_e, name?: unknown) => showWindow(typeof name === 'string' ? name : undefined))

  ipcMain.on('window:titleBarColors', (_e, color: string, symbolColor: string) => {
    if (win && !isMac && typeof color === 'string' && typeof symbolColor === 'string') {
      try {
        win.setTitleBarOverlay({ color, symbolColor, height: HEADER_HEIGHT })
      } catch {
        // Not supported on this platform/window.
      }
    }
  })
}

function createWindow(): void {
  nativeTheme.themeSource = settings.get().theme
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'Claude Instances',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#14161b' : '#f4f5f8',
    titleBarStyle: 'hidden',
    ...(isMac
      ? { trafficLightPosition: { x: 16, y: 16 } }
      : {
          titleBarOverlay: {
            color: nativeTheme.shouldUseDarkColors ? '#101216' : '#ffffff',
            symbolColor: nativeTheme.shouldUseDarkColors ? '#e6e8ee' : '#1f2330',
            height: HEADER_HEIGHT
          }
        }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  win.once('ready-to-show', () => win?.show())

  // Links open in the browser; the app window never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())

  const view = process.env.CLAUDE_INSTANCES_DESKTOP_VIEW ?? ''
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL + (view ? '#' + view : ''))
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), view ? { hash: view } : undefined)
  }

  // Development aid: CLAUDE_INSTANCES_DESKTOP_SCREENSHOT=<file.png> saves a
  // screenshot of the window once it has loaded, then quits.
  const shot = process.env.CLAUDE_INSTANCES_DESKTOP_SCREENSHOT
  if (shot) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        const image = await win!.webContents.capturePage()
        writeFileSync(shot, image.toPNG())
        app.quit()
      }, Number(process.env.CLAUDE_INSTANCES_DESKTOP_SCREENSHOT_DELAY ?? 6000))
    })
  }

  // With the tray on, closing only hides the window: the app, its automatic
  // sessions and notifications go on.
  win.on('close', (e) => {
    if (tray.active && !quitting) {
      e.preventDefault()
      win?.hide()
    }
  })

  win.on('closed', () => {
    win = null
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // Starting the app again shows the window, also when it is hidden in the tray.
  app.on('second-instance', () => showWindow())

  app.whenReady().then(() => {
    if (isWindows) app.setAppUserModelId('io.github.ribeirohugo.claude-instances-desktop')
    registerIpc()
    createWindow()
    autoSessions.start()
    tray.set(settings.get().closeToTray)
    monitor.start()
    activity.start()
    schedules.start()
    app.on('activate', () => showWindow())
  })

  // Quitting by any means, such as Cmd+Q: then the window must really close.
  app.on('before-quit', () => {
    quitting = true
  })

  app.on('will-quit', () => {
    assistant.stop()
    monitor.stop()
    activity.stop()
    schedules.stop()
    stopProcessWorker()
  })

  app.on('window-all-closed', () => {
    if (!isMac && !tray.active) app.quit()
  })
}
