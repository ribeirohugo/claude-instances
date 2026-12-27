import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { ActivityMap, Api, AppAlert, CliRun } from '../shared/types'

const api: Api = {
  platform: process.platform,
  getSystemInfo: (refresh = false) => ipcRenderer.invoke('system:info', refresh),
  listInstances: () => ipcRenderer.invoke('instances:list'),
  getRunning: () => ipcRenderer.invoke('instances:running'),
  getActivity: () => ipcRenderer.invoke('sessions:activity'),
  onActivity: (listener) => {
    const handler = (_e: IpcRendererEvent, activity: ActivityMap): void => listener(activity)
    ipcRenderer.on('sessions:activity', handler)
    return () => ipcRenderer.removeListener('sessions:activity', handler)
  },
  checkLogin: (names) => ipcRenderer.invoke('account:login', names),
  checkUsage: (name) => ipcRenderer.invoke('account:usage', name),
  startPlanSession: (name, force) => ipcRenderer.invoke('account:startSession', name, force),
  create: (options) => ipcRenderer.invoke('instances:create', options),
  clone: (source, name) => ipcRenderer.invoke('instances:clone', source, name),
  rename: (oldName, newName) => ipcRenderer.invoke('instances:rename', oldName, newName),
  remove: (names, purge) => ipcRenderer.invoke('instances:remove', names, purge),
  restore: (name) => ipcRenderer.invoke('instances:restore', name),
  prune: () => ipcRenderer.invoke('instances:prune'),
  setShare: (name, on) => ipcRenderer.invoke('instances:share', name, on),
  envCommand: (name, shell) => ipcRenderer.invoke('instances:env', name, shell),
  installCli: () => ipcRenderer.invoke('cli:install'),
  exec: (line) => ipcRenderer.invoke('cli:exec', line),
  start: (name, options) => ipcRenderer.invoke('instances:start', name, options),
  runAction: (name, action) => ipcRenderer.invoke('instances:action', name, action),
  readConfigFile: (name, file) => ipcRenderer.invoke('config:read', name, file),
  writeConfigFile: (name, file, text, base) => ipcRenderer.invoke('config:write', name, file, text, base),
  getLibrary: (name) => ipcRenderer.invoke('library:get', name),
  createLibraryItem: (name, kind, label, description) => ipcRenderer.invoke('library:create', name, kind, label, description),
  setLibraryState: (name, file, state) => ipcRenderer.invoke('library:state', name, file, state),
  deleteLibraryItem: (name, file) => ipcRenderer.invoke('library:delete', name, file),
  openPath: (path) => ipcRenderer.invoke('shell:openPath', path),
  openConfigFile: (name, file) => ipcRenderer.invoke('shell:openConfigFile', name, file),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  pickFolder: (defaultPath) => ipcRenderer.invoke('dialog:pickFolder', defaultPath),
  pickFile: (labels) => ipcRenderer.invoke('dialog:pickFile', labels),
  copyText: (text) => ipcRenderer.invoke('clipboard:write', text),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  setTitleBarColors: (color, symbolColor) => ipcRenderer.send('window:titleBarColors', color, symbolColor),
  listSessions: (query) => ipcRenderer.invoke('sessions:list', query),
  readSession: (name, id) => ipcRenderer.invoke('sessions:read', name, id),
  resumeSession: (name, id, cwd, fork) => ipcRenderer.invoke('sessions:resume', name, id, cwd, fork),
  deleteSessions: (name, ids) => ipcRenderer.invoke('sessions:delete', name, ids),
  askAssistant: (request) => ipcRenderer.invoke('assistant:ask', request),
  stopAssistant: () => ipcRenderer.invoke('assistant:stop'),
  onAssistantText: (listener) => {
    const handler = (_e: IpcRendererEvent, text: string): void => listener(text)
    ipcRenderer.on('assistant:text', handler)
    return () => ipcRenderer.removeListener('assistant:text', handler)
  },
  onCliRun: (listener) => {
    const handler = (_e: IpcRendererEvent, run: CliRun): void => listener(run)
    ipcRenderer.on('cli:run', handler)
    return () => ipcRenderer.removeListener('cli:run', handler)
  },
  onPlanSession: (listener) => {
    const handler = (_e: IpcRendererEvent, name: string, started: boolean): void => listener(name, started)
    ipcRenderer.on('account:planSession', handler)
    return () => ipcRenderer.removeListener('account:planSession', handler)
  },
  getRecentFolders: () => ipcRenderer.invoke('folders:recent'),
  clearRecentFolders: () => ipcRenderer.invoke('folders:clearRecent'),
  runDoctor: () => ipcRenderer.invoke('doctor:run'),
  fixDoctor: (args) => ipcRenderer.invoke('doctor:fix', args),
  syncPlan: (from, to) => ipcRenderer.invoke('sync:plan', from, to),
  syncCopy: (from, to, items) => ipcRenderer.invoke('sync:copy', from, to, items),
  getTrustedFolders: (name) => ipcRenderer.invoke('trust:list', name),
  untrustFolders: (name, folders) => ipcRenderer.invoke('trust:remove', name, folders),
  getProjects: () => ipcRenderer.invoke('projects:list'),
  changeProjects: (change) => ipcRenderer.invoke('projects:change', change),
  scanProjects: (folder) => ipcRenderer.invoke('projects:scan', folder),
  schedulePrompt: (id, request) => ipcRenderer.invoke('projects:schedule', id, request),
  runSchedule: (id, schedule) => ipcRenderer.invoke('projects:runSchedule', id, schedule),
  onProjects: (listener) => {
    const handler = (): void => listener()
    ipcRenderer.on('projects:changed', handler)
    return () => ipcRenderer.removeListener('projects:changed', handler)
  },
  onAlert: (listener) => {
    const handler = (_e: IpcRendererEvent, alert: AppAlert): void => listener(alert)
    ipcRenderer.on('app:alert', handler)
    return () => ipcRenderer.removeListener('app:alert', handler)
  },
  onShowInstance: (listener) => {
    const handler = (_e: IpcRendererEvent, name: string): void => listener(name)
    ipcRenderer.on('app:showInstance', handler)
    return () => ipcRenderer.removeListener('app:showInstance', handler)
  },
  onOpenInstance: (listener) => {
    const handler = (_e: IpcRendererEvent, name: string): void => listener(name)
    ipcRenderer.on('app:openInstance', handler)
    return () => ipcRenderer.removeListener('app:openInstance', handler)
  },
  setTrayLabels: (labels) => ipcRenderer.send('tray:labels', labels),
  showWindow: (name) => ipcRenderer.send('window:show', name)
}

contextBridge.exposeInMainWorld('api', api)
