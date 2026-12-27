// Types shared by the Electron main process, the preload bridge and the UI.

import type { ActionId } from './actions'
import type { AssistantReply, AssistantRequest } from './assistant'
import type { LanguageSetting } from './languages'
import type { LaunchOptions } from './launch'
import type { LibraryKind, LibraryState } from './library'
import type { ScheduleWhen } from './schedule'

/** One Claude Code instance, as reported by `claude-instances inspect --json`. */
export interface Instance {
  name: string
  /** `claude-<name>`, or null when the instance was removed and only its config folder is left. */
  command: string | null
  config: string
  launchers: string[]
  account: string | null
  org: string | null
  /** ISO date of the last use, or null if never used. */
  lastUsed: string | null
  sizeBytes: number
  /** True for config folders kept by `rm` (shown by `ls -a` as "(removed)"). */
  removed: boolean
  /** True for the original Claude Code (`claude`, ~/.claude), which claude-instances never changes or removes. */
  main: boolean
  /** The instance loads your main ~/.claude/CLAUDE.md; null for main. */
  shares: boolean | null
}

/**
 * - logged-in: Claude Code has a login it considers valid.
 * - logged-out: never logged in, or logged out.
 * - expired: the login itself has expired.
 * - rejected: the login looks valid locally, but the server refused it.
 * - unknown: the check could not run (see error).
 */
export type LoginState = 'logged-in' | 'logged-out' | 'expired' | 'rejected' | 'unknown'

/** An instance's login, from `claude auth status`. */
export interface LoginStatus {
  state: LoginState
  /** How it logs in, as Claude Code names it, e.g. `claude.ai`. */
  method: string | null
  email: string | null
  org: string | null
  /** Subscription plan, e.g. `pro` or `max`. */
  plan: string | null
  /** ISO date the login expires (not the short-lived access token). */
  expiresAt: string | null
  /** Why the state is unknown. */
  error: string | null
  checkedAt: number
}

/** One usage limit of a plan, e.g. the 5-hour session or the weekly limit. */
export interface UsageLimit {
  kind: string
  label: string
  /** 0-100 */
  percent: number
  /** ISO date the limit resets. */
  resetsAt: string | null
  /** As the server rates it, e.g. `normal`. */
  severity: string | null
}

/** Plan usage, as Claude Code's /usage shows it. */
export interface PlanUsage {
  limits: UsageLimit[]
  /** Extra usage (pay as you go past the plan limits), when the plan has it. */
  extraUsage: { enabled: boolean; percent: number | null } | null
  /** Why there are no numbers. */
  error: string | null
  /** True when the server refused the login. */
  rejected: boolean
  /** It failed because the access token expired, which Claude Code renews when it runs. */
  expired?: boolean
  checkedAt: number
}

/** What starting the 5-hour session of an instance's plan did. */
export type StartSessionResult =
  | { outcome: 'started' }
  /** One was running already, so nothing was sent. */
  | { outcome: 'running'; resetsAt: string | null }
  /** It could not be checked, so nothing was sent. */
  | { outcome: 'unknown'; reason: string }
  /** `retry`: the login could not be checked, so nothing was sent and it can be tried again soon. */
  | { outcome: 'failed'; reason: string; retry?: boolean }

/** Instance name -> process ids of the Claude Code processes running for it. */
export type RunningMap = Record<string, number[]>

/**
 * What an open session is doing: working on an answer, waiting for the user to
 * allow or answer something, or idle at its prompt.
 */
export type SessionState = 'working' | 'waiting' | 'idle'

/** A session that is open now, or runs in the background. */
export interface LiveSession {
  /** Tells it from the other sessions of its instance. */
  key: string
  /** The session id, as in SessionInfo; null while it has none. */
  id: string | null
  title: string | null
  cwd: string
  background: boolean
  /** It has a process. A background session can wait for the user without one. */
  alive: boolean
  state: SessionState
  /** What it waits for, as Claude Code says it, e.g. `permission prompt`. */
  waitingFor: string | null
}

/** Instance name -> its open sessions. Without the instances that have none. */
export type ActivityMap = Record<string, LiveSession[]>

export type CliSource = 'custom' | 'installed' | 'bundled' | 'none'

/**
 * What installing with the program bundled with the app would do: install the
 * missing command, update an older one, or nothing (null).
 */
export type CliInstallAction = 'install' | 'update' | null

/** The claude-instances command installed on this computer. */
export interface InstalledCli {
  path: string
  version: string | null
  /** `script` is the earlier shell / PowerShell version, which the app replaces. */
  kind: 'binary' | 'script'
}

export interface SystemInfo {
  platform: string
  appVersion: string
  electronVersion: string
  home: string
  binDir: string
  cli: {
    found: boolean
    source: CliSource
    path: string | null
    version: string | null
    error: string | null
    /** The installed command, when the bundled program could check; null when it is not installed. */
    installed: InstalledCli | null
    /** What the "install" button would do. */
    installAction: CliInstallAction
    /** False when the launchers folder is missing from PATH, so terminals cannot find the commands. */
    binDirOnPath: boolean
  }
  claude: {
    found: boolean
    version: string | null
  }
  hasWindowsTerminal: boolean
}

/** One execution of the CLI, streamed to the UI's terminal panel. */
export interface CliRun {
  id: number
  args: string[]
  /** Shown instead of the args when one run covers several commands. */
  display?: string
  /** Background calls the app makes on its own (refreshing the list, etc.). */
  quiet: boolean
  startedAt: number
  finishedAt: number | null
  exitCode: number | null
  stdout: string
  stderr: string
}

export type ThemeSetting = 'system' | 'light' | 'dark'
export type TerminalSetting = 'auto' | 'wt' | 'console'

/** Links folders to an instance: opening another instance there asks first. */
export interface FolderRule {
  /** A folder (it covers its subfolders too), or a pattern: * is one folder name, ** any number. ~ is the home folder. */
  pattern: string
  instance: string
}

export interface AppSettings {
  language: LanguageSetting
  theme: ThemeSetting
  /** Windows only: which terminal opens an instance. */
  terminal: TerminalSetting
  /** Folder instances start in; empty means the home folder. */
  defaultCwd: string
  /** Path to the claude-instances program; empty means detect automatically. */
  cliPath: string
  /** Show the app's own background CLI calls in the terminal panel. */
  showBackground: boolean
  /**
   * Fetch plan usage from api.anthropic.com with each instance's OAuth token.
   * Off: the app makes no network requests on its own.
   */
  checkUsage: boolean
  /** What to send to start the 5-hour session of a Claude plan. */
  sessionMessage: string
  /** Send it without being asked when no session is running, for every instance. Uses tokens and needs checkUsage. */
  autoStartSession: boolean
  /** Folder each instance starts in, by name; one without uses defaultCwd. */
  instanceFolders: Record<string, string>
  folderRules: FolderRule[]
  /** Closing the window keeps the app running in the tray (the menu bar on macOS). */
  closeToTray: boolean
  /** System notifications: a session that needs the user, usage at 80%, a limit that reset, a login that expired. */
  notifications: boolean
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'system',
  theme: 'system',
  terminal: 'auto',
  defaultCwd: '',
  cliPath: '',
  showBackground: false,
  checkUsage: true,
  sessionMessage: 'hi',
  autoStartSession: false,
  instanceFolders: {},
  folderRules: [],
  closeToTray: false,
  notifications: true
}

export interface PickFileLabels {
  program: string
  all: string
}

export type CreateSource = { kind: 'empty' } | { kind: 'main' } | { kind: 'instance'; name: string }

export interface CreateOptions {
  name: string
  source: CreateSource
  badge: boolean
  /** Load the main ~/.claude/CLAUDE.md. */
  share: boolean
}

export interface StartOptions {
  /** Working folder; empty uses the default from settings. */
  cwd?: string
  /** Extra arguments for claude, as typed (e.g. `-c`). */
  args?: string
  /** Open it in this project of the Projects page (instead of `cwd`), with one of its tasks as the first message. */
  project?: { id: string; task?: string; model?: string; effort?: string }
}

/** Something to do in a project, which an instance can be started with. */
export interface ProjectTask {
  id: string
  text: string
  done: boolean
  createdAt: number
  /** The last time an instance was opened with it, and which one. */
  started: { at: number; instance: string } | null
}

/** What a project was last opened with, offered again. */
export interface ProjectLaunch {
  instance: string
  /** '' as configured. */
  model: LaunchOptions['model']
  effort: LaunchOptions['effort']
}

/** What became of a scheduled prompt. `missed`: the app was not running, or was offline, at its time. */
export interface ScheduleRun {
  at: number
  outcome: 'started' | 'failed' | 'missed'
  /** Why it failed. */
  error: string | null
}

/** A prompt that starts an instance in a project on its own, once. */
export interface ProjectSchedule {
  id: string
  text: string
  /** The task it was made from, which is marked as started. */
  task: string | null
  launch: ProjectLaunch
  /** The other arguments, e.g. the permission mode. */
  args: string
  when: ScheduleWhen
  /** When it starts, in ms. For the next session or week, as known when it was scheduled. */
  at: number
  createdAt: number
  /** Null while it waits. */
  run: ScheduleRun | null
}

export interface ScheduleRequest {
  text: string
  task?: string
  instance: string
  model: string
  effort: string
  args: string
  when: ScheduleWhen
  /** For `time`, in ms. */
  at?: number
}

/** A folder on the Projects page. */
export interface Project {
  id: string
  path: string
  name: string
  addedAt: number
  launch: ProjectLaunch | null
  tasks: ProjectTask[]
  schedules: ProjectSchedule[]
}

export interface GitInfo {
  /** The branch, or the start of the commit when none is checked out. */
  branch: string | null
  /** Where origin is, without any login in it, e.g. `github.com/me/app`. */
  remote: string | null
}

/** A project, and what its folder says now. */
export interface ProjectInfo extends Project {
  exists: boolean
  /** Null when it is not a Git repository. */
  git: GitInfo | null
}

export type ProjectChange =
  | { kind: 'add'; paths: string[] }
  | { kind: 'rename'; id: string; name: string }
  /** Takes it off the list. Its folder is never touched. */
  | { kind: 'remove'; id: string }
  | { kind: 'add-task'; id: string; text: string }
  | { kind: 'edit-task'; id: string; task: string; text: string }
  | { kind: 'done-task'; id: string; task: string; done: boolean }
  | { kind: 'remove-task'; id: string; task: string }
  | { kind: 'remove-schedule'; id: string; schedule: string }

/** A Git repository a scan found. */
export interface FoundProject {
  path: string
  name: string
  git: GitInfo
  /** The instances that trust it, or a folder it was found in. */
  instances: string[]
  /** It is on the list already. */
  added: boolean
}

export interface ProjectScan {
  projects: FoundProject[]
  /** There was too much to look at, so some may be missing. */
  partial: boolean
  /** Instances whose list of trusted folders could not be read. */
  unreadable: string[]
}

export const CONFIG_FILES = ['settings.json', 'CLAUDE.md', 'keybindings.json'] as const
export type ConfigFile = (typeof CONFIG_FILES)[number]

export interface ConfigFileContent {
  path: string
  exists: boolean
  text: string
  /** Identifies this content of the file (null: it does not exist), to notice a change on disk. */
  version: string | null
}

/** What saving a config file did. `current` is the file on disk now: the saved text, or a change made elsewhere. */
export interface ConfigSaveResult {
  /** False when the file changed on disk after it was read: nothing was written. */
  saved: boolean
  current: ConfigFileContent
}

/** A skill, agent or command of an instance (src/main/library.ts). */
export interface LibraryItem {
  kind: LibraryKind
  /** Its text, as a path in the config folder: `skills/review/SKILL.md`. */
  file: string
  /** What Claude Code and settings.json call it. */
  id: string
  /** The id, or the file name of an agent without one. */
  name: string
  description: string
  state: LibraryState
  /** Its file says that only the user can start it. */
  manual: boolean
  /** Claude Code skips it: an agent without a proper name or a description. */
  ignored: boolean
  /** It is a link to another place. */
  link: boolean
  /** About how many tokens it adds to every session. */
  tokens: number
}

export interface Library {
  items: LibraryItem[]
  /** The folders that are a link out of the config folder, and where to. Nothing is created or deleted in them. */
  links: Partial<Record<LibraryKind, string>>
}

export type EnvShell = 'powershell' | 'cmd' | 'sh'

/** A folder an instance was opened in from the app. */
export interface RecentFolder {
  path: string
  instance: string
  /** When, in ms. */
  at: number
}

export type CheckStatus = 'ok' | 'info' | 'warn' | 'fail'

/** One finding of `claude-instances doctor --json`. */
export interface DoctorCheck {
  status: CheckStatus
  /** The kind of check, e.g. `share` or `launcher`. */
  id: string
  title: string
  detail: string | null
  fix: string | null
  /** Arguments of the claude-instances command that fixes it, when there is one. */
  fixArgs: string[] | null
}

export interface DoctorReport {
  ok: boolean
  checks: DoctorCheck[]
  checkedAt: number
}

/**
 * How an item compares, from `claude-instances sync <from> <to> --json`:
 * different, missing (only in from), extra (only in to, never touched) or same.
 */
export type SyncState = 'different' | 'missing' | 'extra' | 'same'

export interface SyncPlan {
  from: string
  to: string
  /** Files and folder entries (skills/review), as slash-separated paths. */
  items: { path: string; state: SyncState }[]
}

/**
 * What to know about a trusted folder: `private` ones can hold logins or keys,
 * `broad` ones hold several projects, or the whole home folder.
 */
export type FolderRisk = 'private' | 'broad'

/** A folder Claude Code starts in without asking whether to trust it. */
export interface TrustedFolder {
  path: string
  exists: boolean
  risk: FolderRisk | null
}

/**
 * Something the app noticed in the background, for a system notification.
 * The UI words it, in its language.
 */
export type AppAlert =
  | { kind: 'usage'; name: string; limit: string; percent: number; resetsAt: string | null }
  | { kind: 'reset'; name: string; limit: string }
  | { kind: 'login'; name: string; state: 'expired' | 'rejected' }
  | { kind: 'session'; name: string; title: string | null; waitingFor: string | null }
  | { kind: 'schedule'; name: string; project: string; outcome: ScheduleRun['outcome']; error: string | null }

/** Texts of the tray menu, in the language of the app. */
export interface TrayLabels {
  show: string
  open: string
  quit: string
  tooltip: string
  /** Names of the plan limits, by the English one the main process uses. */
  limits: Record<string, string>
}

/** One Claude Code conversation, as reported by `claude-instances sessions --json`. */
export interface SessionInfo {
  instance: string
  /** The session id (a UUID); `claude --resume <id>` continues it. */
  id: string
  title: string
  firstPrompt: string
  lastPrompt: string
  /** The folder Claude Code ran in. */
  cwd: string
  gitBranch: string | null
  /** ISO dates. */
  started: string | null
  updated: string
  sizeBytes: number
  /** The transcript file. */
  file: string
  /** True while a running Claude Code has the session open. */
  live: boolean
  /** With a search: how often it matched, and the text around the first match. */
  matches?: number
  snippet?: string
}

export type SessionEntryKind =
  | 'prompt'
  | 'reply'
  | 'thinking'
  | 'tool-call'
  | 'tool-result'
  | 'command'
  | 'command-output'
  | 'notice'
  | 'summary'

export interface SessionEntry {
  kind: SessionEntryKind
  /** ISO date, or null when unknown. */
  time: string | null
  text: string
  /** The tool's name, for tool calls and results. */
  tool?: string
  isError?: boolean
  /** True when the text was cut short. */
  truncated?: boolean
}

export interface SessionTranscript {
  session: SessionInfo
  entries: SessionEntry[]
}

export interface SessionQuery {
  /** An instance name or main; empty for every instance. */
  instance?: string
  /** Only sessions whose prompts or replies contain this text. */
  search?: string
}

/** The API the preload script exposes to the UI as `window.api`. */
export interface Api {
  platform: string
  getSystemInfo(refresh?: boolean): Promise<SystemInfo>
  listInstances(): Promise<Instance[]>
  getRunning(): Promise<RunningMap>
  /** What the open sessions are doing, as last checked. */
  getActivity(): Promise<ActivityMap>
  onActivity(listener: (activity: ActivityMap) => void): () => void
  /** Local login check (`claude auth status`) of each instance. No network, no tokens. */
  checkLogin(names: string[]): Promise<Record<string, LoginStatus>>
  /** Plan usage from Anthropic's server. Also confirms the login is still accepted. No tokens. */
  checkUsage(name: string): Promise<PlanUsage>
  /**
   * Starts the plan's 5-hour session with a tiny message, unless one is
   * running. `force` sends it also when that cannot be checked. Uses tokens.
   */
  startPlanSession(name: string, force: boolean): Promise<StartSessionResult>
  create(options: CreateOptions): Promise<CliRun>
  clone(source: string, name: string): Promise<CliRun>
  rename(oldName: string, newName: string): Promise<CliRun>
  remove(names: string[], purge: boolean): Promise<CliRun>
  restore(name: string): Promise<CliRun>
  prune(): Promise<CliRun>
  /** Makes an instance load your main ~/.claude/CLAUDE.md, or stop loading it. */
  setShare(name: string, on: boolean): Promise<CliRun>
  envCommand(name: string, shell: EnvShell): Promise<string>
  /** Installs or updates the claude-instances command with the copy bundled with the app. */
  installCli(): Promise<CliRun>
  /** Runs a line typed in the terminal panel, e.g. `ls -a`. */
  exec(line: string): Promise<CliRun>
  start(name: string, options?: StartOptions): Promise<void>
  /** Runs a Claude Code action for an instance: in a terminal window or in the background. */
  runAction(name: string, action: ActionId): Promise<CliRun>
  readConfigFile(name: string, file: string): Promise<ConfigFileContent>
  /** Saves when the file on disk is still `base` (its version when read); otherwise writes nothing. */
  writeConfigFile(name: string, file: string, text: string, base: string | null): Promise<ConfigSaveResult>
  /** The skills, agents and commands of an instance. Their text is read and saved as a config file. */
  getLibrary(name: string): Promise<Library>
  /** Creates one, and returns its file. */
  createLibraryItem(name: string, kind: LibraryKind, label: string, description: string): Promise<string>
  /** Turns one on or off in settings.json. Returns the library after it. */
  setLibraryState(name: string, file: string, state: LibraryState): Promise<Library>
  /** Moves one to the trash. Returns the library after it. */
  deleteLibraryItem(name: string, file: string): Promise<Library>
  openPath(path: string): Promise<void>
  openConfigFile(name: string, file: string): Promise<void>
  openExternal(url: string): Promise<void>
  pickFolder(defaultPath?: string): Promise<string | null>
  pickFile(labels: PickFileLabels): Promise<string | null>
  copyText(text: string): Promise<void>
  getSettings(): Promise<AppSettings>
  setSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  setTitleBarColors(color: string, symbolColor: string): void
  onCliRun(listener: (run: CliRun) => void): () => void
  /** The automatic start found a 5-hour session running, or just started one. */
  onPlanSession(listener: (name: string, started: boolean) => void): () => void
  /** Conversations Claude Code kept, newest first. */
  listSessions(query: SessionQuery): Promise<SessionInfo[]>
  readSession(name: string, id: string): Promise<SessionTranscript>
  /** Opens a terminal in the session's folder that continues it (fork: in a new session). */
  resumeSession(name: string, id: string, cwd: string, fork: boolean): Promise<void>
  /** Deletes sessions for good. */
  deleteSessions(name: string, ids: string[]): Promise<CliRun>
  /** Asks the assistant. Uses tokens of the chosen instance's plan. One question at a time. */
  askAssistant(request: AssistantRequest): Promise<AssistantReply>
  stopAssistant(): Promise<void>
  /** The answer so far, while it is written. */
  onAssistantText(listener: (text: string) => void): () => void
  /** Folders instances were opened in from the app, newest first. */
  getRecentFolders(): Promise<RecentFolder[]>
  clearRecentFolders(): Promise<void>
  /** Runs `claude-instances doctor`. */
  runDoctor(): Promise<DoctorReport>
  /** Runs the fix of a doctor check: its `fixArgs`, which the app checks first. `run` opens a terminal. */
  fixDoctor(args: string[]): Promise<CliRun>
  /** Compares what sync can copy from one instance (or main) into another. */
  syncPlan(from: string, to: string): Promise<SyncPlan>
  /** Copies items of a sync plan into `to`. */
  syncCopy(from: string, to: string, items: string[]): Promise<CliRun>
  /** The folders an instance trusts, from Claude Code's state file. */
  getTrustedFolders(name: string): Promise<TrustedFolder[]>
  /** Makes the instance ask again in these folders. Returns the list after it. Refused while the instance runs. */
  untrustFolders(name: string, folders: string[]): Promise<TrustedFolder[]>
  getProjects(): Promise<ProjectInfo[]>
  /** Changes the list of projects or their tasks. Returns the list after it. */
  changeProjects(change: ProjectChange): Promise<ProjectInfo[]>
  /** Looks for Git repositories in a folder, or in the folders the instances trust. Changes nothing. */
  scanProjects(folder?: string): Promise<ProjectScan>
  /**
   * Schedules a prompt in a project. For the next session or week it reads the
   * plan usage first, and fails when that does not tell. Returns the list after it.
   */
  schedulePrompt(id: string, request: ScheduleRequest): Promise<ProjectInfo[]>
  /** Starts a scheduled prompt now. Returns the list after it. */
  runSchedule(id: string, schedule: string): Promise<ProjectInfo[]>
  /** The app changed the projects on its own: load them again. */
  onProjects(listener: () => void): () => void
  /** Something to notify the user about. */
  onAlert(listener: (alert: AppAlert) => void): () => void
  /** The tray, or a notification, asked to show this page. */
  onShowInstance(listener: (name: string) => void): () => void
  /** The tray could not just open this instance: it needs a question (the folder rules) or an error shown. */
  onOpenInstance(listener: (name: string) => void): () => void
  setTrayLabels(labels: TrayLabels): void
  /** Shows the window and, with a name, that instance's page. */
  showWindow(name?: string): void
}
