import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, net, shell } from 'electron'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { commandFor, isInstanceOrMain, isSessionId, isValidName, MAIN_NAME } from '../shared/names'
import {
  CONFIG_FILES,
  type AppSettings,
  type ConfigFile,
  type CreateOptions,
  type EnvShell,
  type LoginStatus,
  type PickFileLabels,
  type PlanUsage,
  type SessionQuery,
  type StartOptions,
  type StartSessionResult,
  type SystemInfo
} from '../shared/types'
import { checkLogin, checkUsage, usageOff } from './account'
import { runAction } from './actions'
import { Assistant } from './assistant'
import { Cli, claudeVersion, splitArgs } from './cli'
import { binDir, configDir, home, isMac, isWindows, launcherPath } from './paths'
import { AutoSessions, startPlanSession } from './planSession'
import { getRunning, stopProcessWorker } from './processes'
import { SettingsStore } from './settings'
import { hasWindowsTerminal, openTerminal } from './terminal'

const HEADER_HEIGHT = 48

let win: BrowserWindow | null = null
const settings = new SettingsStore(join(app.getPath('userData'), 'settings.json'))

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
const readUsage = async (name: string): Promise<PlanUsage> => (settings.get().checkUsage ? checkUsage(name) : usageOff())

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

function assertFile(file: unknown): ConfigFile {
  if (!CONFIG_FILES.includes(file as ConfigFile)) throw new Error(`Not an editable file: ${String(file)}`)
  return file as ConfigFile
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

async function startInstance(name: string, options: StartOptions = {}): Promise<void> {
  const s = settings.get()
  const cwd = [options.cwd, s.defaultCwd, home].find((d): d is string => !!d && isDir(d)) ?? home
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
    knownNames = list.filter((i) => !i.removed && !i.main).map((i) => i.name)
    activeNames = list.filter((i) => !i.removed).map((i) => i.name)
    // The first list comes right after the app opens: do not wait for the timer.
    void autoSessions.tick()
    return list
  })

  ipcMain.handle('instances:running', () => getRunning(knownNames))

  ipcMain.handle('account:login', async (_e, names: string[]) => {
    const valid = [...new Set((Array.isArray(names) ? names : []).map(assertTarget))]
    const result: Record<string, LoginStatus> = {}
    // Each check starts claude (a few hundred ms); a few at a time.
    let next = 0
    const worker = async (): Promise<void> => {
      while (next < valid.length) {
        const n = valid[next++]
        result[n] = await checkLogin(n)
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

  ipcMain.handle('instances:rename', (_e, oldName: string, newName: string) =>
    cli.mutate(['rename', assertName(oldName), assertName(newName)])
  )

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

  ipcMain.handle('config:read', (_e, name: string, file: ConfigFile) => {
    const path = join(configDir(assertTarget(name)), assertFile(file))
    const exists = existsSync(path)
    return { path, exists, text: exists ? readFileSync(path, 'utf8') : '' }
  })

  ipcMain.handle('config:write', (_e, name: string, file: ConfigFile, text: string) => {
    const dir = configDir(assertTarget(name))
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, assertFile(file)), String(text), 'utf8')
  })

  ipcMain.handle('shell:openPath', async (_e, path: string) => {
    const err = await shell.openPath(String(path))
    if (err) throw new Error(err)
  })

  ipcMain.handle('shell:openConfigFile', async (_e, name: string, file: ConfigFile) => {
    const path = join(configDir(assertTarget(name)), assertFile(file))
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

  ipcMain.handle('settings:set', (_e, patch: Partial<AppSettings>) => {
    const before = settings.get()
    const next = settings.update(patch)
    nativeTheme.themeSource = next.theme
    if (next.cliPath !== before.cliPath) systemInfo = null
    if ((next.autoStartSession && !before.autoStartSession) || (next.checkUsage && !before.checkUsage)) autoSessions.reset()
    return next
  })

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

  win.on('closed', () => {
    win = null
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(() => {
    if (isWindows) app.setAppUserModelId('io.github.ribeirohugo.claude-instances-desktop')
    registerIpc()
    createWindow()
    autoSessions.start()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('will-quit', () => {
    assistant.stop()
    stopProcessWorker()
  })

  app.on('window-all-closed', () => {
    if (!isMac) app.quit()
  })
}
