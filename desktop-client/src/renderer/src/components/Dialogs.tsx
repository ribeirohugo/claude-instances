import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined'
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  createFilterOptions,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Radio,
  RadioGroup,
  Select,
  Stack,
  TextField,
  Typography
} from '@mui/material'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { actionCommand, getAction, type ActionId } from '../../../shared/actions'
import {
  EFFORTS,
  isWorktreeName,
  launchArgs,
  MAX_TASK,
  MODELS,
  NO_LAUNCH_OPTIONS,
  PERMISSION_MODES,
  promptArgs,
  SKIP_PERMISSIONS,
  taskPrompt,
  type LaunchOptions,
  type PermissionMode
} from '../../../shared/launch'
import { commandFor, nameProblem } from '../../../shared/names'
import { startSessionCommand } from '../../../shared/planSession'
import { otherInstanceFor, ruleFor } from '../../../shared/projects'
import { nextStart, type ScheduleWhen } from '../../../shared/schedule'
import type { CreateSource, ProjectInfo, StartOptions } from '../../../shared/types'
import { api, SEP } from '../api'
import { commandLine, dateTimeInput, dayTime, formatSize, shellArg, tildePath, untilTime } from '../format'
import { msg, rich, t, tm, tn } from '../i18n'
import { useStore } from '../store'
import { ChoiceDialog, EquivalentCommand, Mono } from './common'
import { WHEN_LABELS } from './ProjectSchedules'

function useSubmit(): [boolean, (work: () => Promise<boolean>) => Promise<void>] {
  const { closeDialog } = useStore()
  const [busy, setBusy] = useState(false)
  const run = async (work: () => Promise<boolean>): Promise<void> => {
    setBusy(true)
    try {
      if (await work()) closeDialog()
    } finally {
      setBusy(false)
    }
  }
  return [busy, run]
}

function Frame({
  title,
  children,
  onSubmit,
  submitLabel,
  busy,
  disabled,
  danger
}: {
  title: string
  children: ReactNode
  onSubmit: () => void
  submitLabel: string
  busy: boolean
  disabled?: boolean
  danger?: boolean
}): ReactNode {
  const { closeDialog } = useStore()
  return (
    <Dialog
      open
      onClose={() => !busy && closeDialog()}
      fullWidth
      maxWidth="sm"
      slotProps={{
        paper: {
          component: 'form',
          onSubmit: (e: FormEvent) => {
            e.preventDefault()
            if (!busy && !disabled) onSubmit()
          }
        }
      }}
    >
      <DialogTitle sx={{ fontWeight: 600 }}>{title}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 0.5 }}>
          {children}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={closeDialog} disabled={busy}>
          {t('Cancel')}
        </Button>
        <Button type="submit" variant="contained" color={danger ? 'error' : 'primary'} disabled={busy || disabled}>
          {busy ? t('Working…') : submitLabel}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

function NameField({ value, onChange, problem, label = t('Name') }: { value: string; onChange: (v: string) => void; problem: string | null; label?: string }): ReactNode {
  const touched = value.length > 0
  return (
    <TextField
      autoFocus
      fullWidth
      label={label}
      value={value}
      onChange={(e) => onChange(e.target.value.toLowerCase().replace(/\s+/g, '-'))}
      error={touched && !!problem}
      helperText={
        touched && problem ? (
          tm(problem)
        ) : value ? (
          <>
            {t('Command')} <Mono>claude-{value}</Mono> · {t('Config folder')} <Mono>{`~${SEP}.claude-instances${SEP}${value}`}</Mono>
          </>
        ) : (
          t('Lowercase letters, digits and dashes, e.g. work, personal, client-a')
        )
      }
      slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off' } }}
    />
  )
}

function CreateDialog({ from }: { from?: string }): ReactNode {
  const { active, managed, removed, create } = useStore()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<CreateSource['kind']>(from === 'main' ? 'main' : from ? 'instance' : 'empty')
  const [chosen, setSource] = useState(from ?? '')
  // The list may still be loading when the dialog opens.
  const source = chosen || managed[0]?.name || ''
  const [badge, setBadge] = useState(true)
  const [share, setShare] = useState(true)
  const [startAfter, setStartAfter] = useState(true)
  const [busy, submit] = useSubmit()

  const problem = nameProblem(name, active.map((i) => i.name))
  const kept = removed.some((i) => i.name === name)
  const src: CreateSource = kind === 'instance' ? { kind, name: source } : { kind }
  const args = ['create', name || '<name>']
  if (kind === 'main') args.push('--copy-config')
  if (kind === 'instance') args.push('--from', source)
  if (!badge) args.push('--no-badge')
  if (!share) args.push('--no-share')

  return (
    <Frame
      title={t('Create instance')}
      submitLabel={startAfter ? t('Create and open') : t('Create')}
      busy={busy}
      disabled={!!problem || (kind === 'instance' && !source)}
      onSubmit={() => void submit(() => create({ name, source: src, badge, share }, startAfter))}
    >
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('A new Claude Code with its own command, login, settings and history. It asks you to log in the first time it starts.')}
      </Typography>
      <NameField value={name} onChange={setName} problem={problem} />
      {kept && !problem && (
        <Alert severity="info">
          {rich('A config folder kept from a removed {name} instance exists. It will be reused, with its login and history.', { name: <Mono>{name}</Mono> })}
        </Alert>
      )}

      <Box>
        <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
          {t('Start from')}
        </Typography>
        <RadioGroup value={kind} onChange={(e) => setKind(e.target.value as CreateSource['kind'])}>
          <FormControlLabel value="empty" control={<Radio size="small" />} label={<Typography variant="body2">{t('An empty configuration')}</Typography>} />
          <FormControlLabel
            value="main"
            control={<Radio size="small" />}
            label={
              <Typography variant="body2">
                {rich('A copy of my main {folder} setup', { folder: <Mono>~/.claude</Mono> })}
              </Typography>
            }
          />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <FormControlLabel
              value="instance"
              disabled={managed.length === 0}
              control={<Radio size="small" />}
              label={<Typography variant="body2">{t('A copy of another instance')}</Typography>}
            />
            <Select size="small" value={source} disabled={kind !== 'instance' || managed.length === 0} onChange={(e) => setSource(e.target.value)} sx={{ minWidth: 180 }}>
              {managed.map((i) => (
                <MenuItem key={i.name} value={i.name}>
                  {i.name}
                </MenuItem>
              ))}
            </Select>
          </Box>
        </RadioGroup>
        {kind !== 'empty' && (
          <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.5 }}>
            {kind === 'main' && share
              ? t('Copies settings.json, keybindings.json, skills, agents and commands (CLAUDE.md is loaded from your main one instead).')
              : t('Copies CLAUDE.md, settings.json, keybindings.json, skills, agents and commands.')}{' '}
            {t('Logins, history and project data are never copied.')}
          </Typography>
        )}
      </Box>

      <Box>
        <FormControlLabel
          control={<Checkbox size="small" checked={badge} onChange={(e) => setBadge(e.target.checked)} />}
          label={<Typography variant="body2">{t('Show the instance name inside {ai} (status line and startup message)', { ai: 'Claude Code' })}</Typography>}
        />
        <FormControlLabel
          control={<Checkbox size="small" checked={share} onChange={(e) => setShare(e.target.checked)} />}
          label={
            <Typography variant="body2">
              {rich('Load my main {file} too, so instructions I give my main Claude Code apply here as well', { file: <Mono>~/.claude/CLAUDE.md</Mono> })}
            </Typography>
          }
        />
        <FormControlLabel
          control={<Checkbox size="small" checked={startAfter} onChange={(e) => setStartAfter(e.target.checked)} />}
          label={<Typography variant="body2">{t('Open it in a terminal when created')}</Typography>}
        />
      </Box>

      <EquivalentCommand command={commandLine(args)} />
    </Frame>
  )
}

function RenameDialog({ name }: { name: string }): ReactNode {
  const { instances, running, rename } = useStore()
  const [value, setValue] = useState(name)
  const [busy, submit] = useSubmit()
  const all = (instances ?? []).map((i) => i.name)
  const problem = value === name ? t('Enter a new name') : nameProblem(value, all)
  const isRunning = (running[name]?.length ?? 0) > 0
  return (
    <Frame title={t('Rename {name}', { name })} submitLabel={t('Rename')} busy={busy} disabled={!!problem || isRunning} onSubmit={() => void submit(() => rename(name, value))}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('Renames the command and moves the config folder. Login, history and settings move with it.')}
      </Typography>
      {isRunning && <Alert severity="warning">{t('This instance is running. Close it first: its config folder cannot be moved while in use.')}</Alert>}
      <NameField value={value} onChange={setValue} problem={problem} label={t('New name')} />
      <EquivalentCommand command={commandLine(['rename', name, value || '<new>'])} />
    </Frame>
  )
}

function CloneDialog({ name }: { name: string }): ReactNode {
  const { instances, clone } = useStore()
  const [value, setValue] = useState(`${name}-copy`)
  const [busy, submit] = useSubmit()
  const problem = nameProblem(value, (instances ?? []).map((i) => i.name))
  return (
    <Frame title={t('Clone {name}', { name })} submitLabel={t('Clone')} busy={busy} disabled={!!problem} onSubmit={() => void submit(() => clone(name, value))}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {rich('Creates a new instance with a copy of the setup of {source}: {list}. The login and history are not copied.', {
          source: <Mono>{name === 'main' ? '~/.claude' : name}</Mono>,
          list: t('CLAUDE.md, settings.json, keybindings.json, skills, agents and commands')
        })}
      </Typography>
      <NameField value={value} onChange={setValue} problem={problem} label={t('New instance name')} />
      <EquivalentCommand command={commandLine(['clone', name, value || '<new>'])} />
    </Frame>
  )
}

function DeleteDialog({ names }: { names: string[] }): ReactNode {
  const { instances, running, remove, system } = useStore()
  const [purge, setPurge] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [busy, submit] = useSubmit()
  const list = (instances ?? []).filter((i) => names.includes(i.name))
  const size = list.reduce((n, i) => n + i.sizeBytes, 0)
  const runningNames = names.filter((n) => (running[n]?.length ?? 0) > 0)
  const expected = names.length === 1 ? names[0] : 'delete'
  const single = names.length === 1
  const args = ['rm', ...names, ...(purge ? ['--purge', '--yes'] : [])]

  return (
    <Frame
      title={single ? t('Delete {name}', { name: names[0] }) : tn(names.length, 'Delete {n} instance', 'Delete {n} instances')}
      submitLabel={purge ? t('Delete permanently') : t('Delete')}
      danger
      busy={busy}
      disabled={purge && confirm !== expected}
      onSubmit={() => void submit(() => remove(names, purge))}
    >
      {!single && (
        <Typography variant="body2">
          <Mono>{names.join(', ')}</Mono>
        </Typography>
      )}
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {single
          ? rich('Removes the {name} command. By default the config folder (login, history, settings) is kept and listed under Removed, so you can restore it later.', {
              name: <Mono>claude-{names[0]}</Mono>
            })
          : t('Removes the commands. By default the config folders (login, history, settings) are kept and listed under Removed, so you can restore them later.')}
      </Typography>
      {runningNames.length > 0 && (
        <Alert severity="warning">
          {t('Running now: {names}. Close first, especially before deleting config folders.', { names: runningNames.join(', ') })}
        </Alert>
      )}
      <FormControlLabel
        control={<Checkbox checked={purge} onChange={(e) => setPurge(e.target.checked)} color="error" />}
        label={
          <Typography variant="body2">
            {single
              ? t('Also delete the config folder ({size}): login, history and settings', { size: formatSize(size) })
              : t('Also delete the config folders ({size}): login, history and settings', { size: formatSize(size) })}
          </Typography>
        }
      />
      {purge && (
        <Box>
          <Alert severity="error" sx={{ mb: 1.5 }}>
            {t('This permanently deletes {folders}. It cannot be undone.', { folders: list.map((i) => tildePath(i.config, system?.home)).join(', ') })}
          </Alert>
          <TextField
            autoFocus
            fullWidth
            size="small"
            label={t('Type "{text}" to confirm', { text: expected })}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off' } }}
          />
        </Box>
      )}
      <EquivalentCommand command={commandLine(args)} />
    </Frame>
  )
}

const matching = createFilterOptions<string>()

const MODE_LABELS: Record<PermissionMode, string> = {
  manual: msg('Manual'),
  acceptEdits: msg('Accept edits'),
  plan: msg('Plan mode'),
  auto: msg('Auto mode'),
  bypassPermissions: msg('Bypass permissions')
}

function OptionSelect<T extends string>({
  label,
  value,
  options,
  onChange
}: {
  label: string
  value: T | ''
  options: readonly { value: T; label: string }[]
  onChange: (v: T | '') => void
}): ReactNode {
  return (
    <TextField
      select
      fullWidth
      size="small"
      label={label}
      value={value}
      onChange={(e) => onChange(e.target.value as T | '')}
      slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
    >
      <MenuItem value="">
        <em>{t('As configured')}</em>
      </MenuItem>
      {options.map((o) => (
        <MenuItem key={o.value} value={o.value}>
          {o.label}
        </MenuItem>
      ))}
    </TextField>
  )
}

/** The options of Claude Code: what it uses for this session, instead of the instance's settings. */
function LaunchFields({ value, onChange, cont }: { value: LaunchOptions; onChange: (v: LaunchOptions) => void; cont: boolean }): ReactNode {
  const set = (patch: Partial<LaunchOptions>): void => onChange({ ...value, ...patch })
  const badName = value.worktreeName !== '' && !isWorktreeName(value.worktreeName)
  const plain = <T extends string>(list: readonly T[]): { value: T; label: string }[] => list.map((v) => ({ value: v, label: v }))
  const check = (key: 'worktree' | 'chrome' | 'remoteControl', label: string, disabled = false): ReactNode => (
    <FormControlLabel
      sx={{ ml: 0 }}
      disabled={disabled}
      control={<Checkbox size="small" checked={value[key] && !disabled} onChange={(e) => set({ [key]: e.target.checked })} />}
      label={<Typography variant="body2">{label}</Typography>}
    />
  )
  return (
    <>
      <Stack direction="row" spacing={1.5}>
        <OptionSelect label={t('Model')} value={value.model} options={plain(MODELS)} onChange={(model) => set({ model })} />
        <OptionSelect label={t('Effort')} value={value.effort} options={plain(EFFORTS)} onChange={(effort) => set({ effort })} />
        <OptionSelect
          label={t('Permissions')}
          value={value.permissionMode}
          options={PERMISSION_MODES.map((m) => ({ value: m, label: t(MODE_LABELS[m]) }))}
          onChange={(permissionMode) => set({ permissionMode })}
        />
      </Stack>
      <FormControlLabel
        sx={{ ml: 0 }}
        control={
          <Checkbox
            size="small"
            color="warning"
            checked={value.permissionMode === 'bypassPermissions'}
            onChange={(e) => set({ permissionMode: e.target.checked ? 'bypassPermissions' : '' })}
          />
        }
        label={
          <Typography variant="body2">
            {t('Never ask for permission')} (<Mono>{SKIP_PERMISSIONS}</Mono>)
          </Typography>
        }
      />
      {value.permissionMode === 'bypassPermissions' && (
        <Alert severity="warning">
          {t('Claude Code will run commands and change files without asking. Use it only in an isolated environment, such as a container.')}
        </Alert>
      )}
      <Stack>
        {check('worktree', t('Work in a new Git worktree, so its changes stay apart'), cont)}
        {value.worktree && !cont && (
          <TextField
            size="small"
            label={t('Worktree name')}
            value={value.worktreeName}
            onChange={(e) => set({ worktreeName: e.target.value.trim() })}
            error={badName}
            helperText={badName ? t('Use letters, digits, dots, dashes and underscores') : t('Empty picks one. The folder must be in a Git repository.')}
            sx={{ my: 1, ml: 4.75 }}
            slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off' } }}
          />
        )}
        {check('chrome', t('Let it use Chrome'))}
        {check('remoteControl', t('Allow Remote Control, from claude.ai and the Claude app'))}
      </Stack>
    </>
  )
}

function StartDialog({ name }: { name: string }): ReactNode {
  const { settings, system, start } = useStore()
  const [cwd, setCwd] = useState(settings.instanceFolders[name] || settings.defaultCwd)
  const [recent, setRecent] = useState<string[]>([])
  // Until something is typed, every recent folder is offered, not only those like the folder filled in.
  const [typed, setTyped] = useState(false)
  useEffect(() => {
    let alive = true
    void api.getRecentFolders().then((list) => {
      // This instance's folders first, then the others'.
      const paths = [...list.filter((r) => r.instance === name), ...list.filter((r) => r.instance !== name)].map((r) => r.path)
      if (alive) setRecent([...new Set(paths)])
    })
    return () => {
      alive = false
    }
  }, [name])
  const [cont, setCont] = useState(false)
  const [extra, setExtra] = useState('')
  const [launch, setLaunch] = useState(NO_LAUNCH_OPTIONS)
  const [busy, submit] = useSubmit()
  // A new worktree has no conversation to continue.
  const worktree = launch.worktree && !cont
  const args = [cont ? '-c' : '', launchArgs({ ...launch, worktree }, extra)].filter(Boolean).join(' ')
  const folder = cwd || system?.home || '~'
  return (
    <Frame
      title={t('Open {name}', { name })}
      submitLabel={t('Open in terminal')}
      busy={busy}
      disabled={worktree && launch.worktreeName !== '' && !isWorktreeName(launch.worktreeName)}
      onSubmit={() => void submit(() => start(name, { cwd, args }))}
    >
      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
        <Autocomplete
          freeSolo
          fullWidth
          options={recent}
          inputValue={cwd}
          onInputChange={(_e, v, reason) => {
            setCwd(v)
            setTyped(reason === 'input')
          }}
          filterOptions={(options, state) => (typed ? matching(options, state) : options)}
          renderInput={(params) => (
            <TextField
              {...params}
              label={t('Project folder')}
              placeholder={system?.home}
              helperText={t('Claude Code starts in this folder. Empty uses the default from Settings.')}
              slotProps={{ ...params.slotProps, inputLabel: { ...params.slotProps.inputLabel, shrink: true } }}
            />
          )}
        />
        <Button
          startIcon={<FolderOpenOutlined />}
          sx={{ mt: 1, flexShrink: 0 }}
          onClick={async () => {
            const dir = await api.pickFolder(cwd || undefined)
            if (dir) setCwd(dir)
          }}
        >
          {t('Browse')}
        </Button>
      </Stack>
      <FormControlLabel
        control={<Checkbox size="small" checked={cont} onChange={(e) => setCont(e.target.checked)} />}
        label={
          <Typography variant="body2">
            {t('Continue the most recent conversation in this folder')} (<Mono>-c</Mono>)
          </Typography>
        }
      />
      <LaunchFields value={launch} onChange={setLaunch} cont={cont} />
      <TextField
        fullWidth
        label={t('Extra arguments for {command}', { command: 'claude' })}
        value={extra}
        onChange={(e) => setExtra(e.target.value)}
        placeholder="--add-dir ..."
        slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: 'monospace' } } }}
      />
      <EquivalentCommand command={`cd "${folder}" && ${commandFor(name)}${args ? ' ' + args : ''}`} />
    </Frame>
  )
}

/** Picks an instance and its options, for opening it in a project. */
function useProjectLaunch(project: ProjectInfo): {
  /** '' while there is no instance. */
  name: string
  model: LaunchOptions['model']
  effort: LaunchOptions['effort']
  /** The options besides the model and the effort. `cont`: it continues a conversation. */
  args: (cont: boolean) => string
  valid: (cont: boolean) => boolean
  fields: (cont: boolean) => ReactNode
} {
  const { active, settings, system } = useStore()
  const names = active.map((i) => i.name)
  const last = project.launch && names.includes(project.launch.instance) ? project.launch : null
  // The last one used here, else the one the folder rules link it to.
  const [chosen, setChosen] = useState(() => last?.instance ?? ruleFor(project.path, settings.folderRules, system?.home ?? '', api.platform)?.instance ?? '')
  // The list may still be loading when the dialog opens.
  const name = names.includes(chosen) ? chosen : ((active.find((i) => !i.main) ?? active[0])?.name ?? '')
  const [launch, setLaunch] = useState<LaunchOptions>({ ...NO_LAUNCH_OPTIONS, model: last?.model ?? '', effort: last?.effort ?? '' })
  return {
    name,
    model: launch.model,
    effort: launch.effort,
    args: (cont) => launchArgs({ ...launch, model: '', effort: '', worktree: launch.worktree && !cont }),
    valid: (cont) => name !== '' && !(launch.worktree && !cont && launch.worktreeName !== '' && !isWorktreeName(launch.worktreeName)),
    fields: (cont) => (
      <>
        <TextField select fullWidth size="small" label={t('Instance')} value={name} onChange={(e) => setChosen(e.target.value)}>
          {active.map((i) => (
            <MenuItem key={i.name} value={i.name}>
              {commandFor(i.name)}
              {i.account ? ` · ${i.account}` : ''}
            </MenuItem>
          ))}
        </TextField>
        <LaunchFields value={launch} onChange={setLaunch} cont={cont} />
      </>
    )
  }
}

/** Opens an instance in a project, with one of its tasks as the first message. */
function StartProjectDialog({ project, task: firstTask }: { project: ProjectInfo; task?: string }): ReactNode {
  const { start } = useStore()
  const pick = useProjectLaunch(project)
  const { name, model, effort } = pick
  const [taskId, setTaskId] = useState(firstTask ?? '')
  const [cont, setCont] = useState(false)
  const [busy, submit] = useSubmit()

  const open = project.tasks.filter((x) => !x.done || x.id === firstTask)
  const task = open.find((x) => x.id === taskId)
  const goOn = cont && !task
  const args = [goOn ? '-c' : '', pick.args(goOn)].filter(Boolean).join(' ')
  const prompt = task && taskPrompt(task.text, api.platform)
  const command = [name && commandFor(name), launchArgs({ ...NO_LAUNCH_OPTIONS, model, effort }, args), ...(prompt ? promptArgs(prompt).map(shellArg) : [])]

  return (
    <Frame
      title={t('Open {name}', { name: project.name })}
      submitLabel={t('Open in terminal')}
      busy={busy}
      disabled={!pick.valid(goOn)}
      onSubmit={() => void submit(() => start(name, { cwd: project.path, args, project: { id: project.id, task: task?.id, model, effort } }))}
    >
      {pick.fields(goOn)}
      <TextField
        select
        fullWidth
        size="small"
        label={t('Task')}
        value={task?.id ?? ''}
        onChange={(e) => setTaskId(e.target.value)}
        helperText={task && prompt !== task.text ? t('Line breaks and double quotes of the task change, because the Windows command line cannot pass them.') : undefined}
        slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
      >
        <MenuItem value="">
          <em>{t('No task')}</em>
        </MenuItem>
        {open.map((x) => (
          <MenuItem key={x.id} value={x.id}>
            <Typography component="span" variant="body2" noWrap sx={{ maxWidth: 480 }}>
              {x.text}
            </Typography>
          </MenuItem>
        ))}
      </TextField>
      {!task && (
        <FormControlLabel
          control={<Checkbox size="small" checked={cont} onChange={(e) => setCont(e.target.checked)} />}
          label={
            <Typography variant="body2">
              {t('Continue the most recent conversation in this folder')} (<Mono>-c</Mono>)
            </Typography>
          }
        />
      )}
      <EquivalentCommand command={`cd "${project.path}" && ${command.filter(Boolean).join(' ')}`} />
    </Frame>
  )
}

/** Schedules a prompt that starts an instance in a project on its own. */
function ScheduleDialog({ project, task: taskId }: { project: ProjectInfo; task?: string }): ReactNode {
  const { active, settings, system, usage, schedulePrompt, updateSettings } = useStore()
  const pick = useProjectLaunch(project)
  const { name, model, effort } = pick
  const task = project.tasks.find((x) => x.id === taskId)
  const [text, setText] = useState(task?.text ?? '')
  const [chosen, setChosen] = useState<ScheduleWhen>('time')
  // The next full hour, at least half an hour from now.
  const [now] = useState(Date.now)
  const [time, setTime] = useState(() => dateTimeInput(Math.ceil((now + 30 * 60_000) / 3_600_000) * 3_600_000))
  const [busy, submit] = useSubmit()

  // Those two come from the plan usage.
  const planned = settings.checkUsage && api.platform !== 'darwin'
  const when = planned ? chosen : 'time'
  const at = Date.parse(time)
  const prompt = taskPrompt(text, api.platform)
  const args = pick.args(false)
  const command = [name && commandFor(name), launchArgs({ ...NO_LAUNCH_OPTIONS, model, effort }, args), ...(prompt ? promptArgs(prompt).map(shellArg) : [])]
  const rules = settings.folderRules.filter((r) => active.some((i) => i.name === r.instance))
  const linked = name && otherInstanceFor(project.path, name, rules, system?.home ?? '', api.platform)

  const plan = (w: 'session' | 'week'): string => {
    const known = usage[name]
    const next = known ? nextStart(known, w, now) : null
    if (next === null) return t('The app checks when that is as you schedule it.')
    if (next <= now) return t('None is running now, so it starts right away.')
    return `${dayTime(next)} · ${untilTime(new Date(next).toISOString())}`
  }
  const option = (value: ScheduleWhen, note?: string): ReactNode => (
    <FormControlLabel
      value={value}
      disabled={value !== 'time' && !planned}
      sx={{ alignItems: 'flex-start', mb: 0.5 }}
      control={<Radio size="small" sx={{ py: 0.5 }} />}
      label={
        <>
          <Typography variant="body2" sx={{ pt: 0.4 }}>
            {t(WHEN_LABELS[value])}
          </Typography>
          {note && (
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {note}
            </Typography>
          )}
        </>
      }
    />
  )

  return (
    <Frame
      title={t('Schedule a prompt in {name}', { name: project.name })}
      submitLabel={t('Schedule')}
      busy={busy}
      disabled={!pick.valid(false) || !prompt || (when === 'time' && Number.isNaN(at))}
      onSubmit={() => void submit(() => schedulePrompt(project.id, { text, task: task?.id, instance: name, model, effort, args, when, at: when === 'time' ? at : undefined }))}
    >
      <TextField
        autoFocus
        fullWidth
        multiline
        maxRows={8}
        size="small"
        label={t('Prompt')}
        value={text}
        onChange={(e) => setText(e.target.value)}
        helperText={prompt !== text.trim() ? t('Line breaks and double quotes change, because the Windows command line cannot pass them.') : undefined}
        slotProps={{ inputLabel: { shrink: true }, htmlInput: { maxLength: MAX_TASK, dir: 'auto' } }}
      />
      <Box>
        <RadioGroup value={when} onChange={(e) => setChosen(e.target.value as ScheduleWhen)} aria-label={t('When')}>
          {option('time')}
          {when === 'time' && (
            <TextField
              type="datetime-local"
              size="small"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              // The browser draws its calendar button in the colours of this.
              sx={(theme) => ({ ml: 3.75, mb: 1, alignSelf: 'flex-start', colorScheme: theme.palette.mode })}
              slotProps={{ htmlInput: { min: dateTimeInput(now), 'aria-label': t('Date and time') } }}
            />
          )}
          {option('session', planned ? plan('session') : undefined)}
          {option('week', planned ? plan('week') : undefined)}
        </RadioGroup>
        {!planned && (
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {t('The next session and week need the plan usage, which the app cannot read for this instance.')}
          </Typography>
        )}
      </Box>
      {pick.fields(false)}
      {linked && (
        <Alert severity="warning">
          {rich('Your folder rules link {folder} to {linked}, not to {name}.', {
            folder: <Mono>{tildePath(project.path, system?.home)}</Mono>,
            linked: <Mono>{commandFor(linked)}</Mono>,
            name: <Mono>{commandFor(name)}</Mono>
          })}
        </Alert>
      )}
      <Alert severity="info">
        {t('It opens a terminal at that time. The app must be running and the computer awake. If Claude asks for permission, or whether you trust the folder, it waits for you.')}
        {!settings.closeToTray && (
          <Box sx={{ mt: 0.5, ml: -0.75 }}>
            <Button size="small" color="inherit" onClick={() => void updateSettings({ closeToTray: true })}>
              {t('Keep in the tray')}
            </Button>
          </Box>
        )}
      </Alert>
      <EquivalentCommand command={`cd "${project.path}" && ${command.filter(Boolean).join(' ')}`} />
    </Frame>
  )
}

function PruneDialog(): ReactNode {
  const { removed, prune, system } = useStore()
  const [busy, submit] = useSubmit()
  const size = removed.reduce((n, i) => n + i.sizeBytes, 0)
  return (
    <Frame title={t('Prune removed instances')} submitLabel={tn(removed.length, 'Delete {n} folder', 'Delete {n} folders')} danger busy={busy} disabled={removed.length === 0} onSubmit={() => void submit(prune)}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('Permanently deletes the config folders kept by earlier deletes, with their logins, history and settings ({size} in total). Only folders created by claude-instances are touched.', { size: formatSize(size) })}
      </Typography>
      <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
        {removed.map((i) => (
          <li key={i.name}>
            <Typography variant="body2">
              <Mono>{tildePath(i.config, system?.home)}</Mono>{' '}
              <Typography component="span" variant="caption" sx={{ color: 'text.secondary' }}>
                {i.account ? `${i.account} · ` : ''}
                {formatSize(i.sizeBytes)}
              </Typography>
            </Typography>
          </li>
        ))}
      </Box>
      <EquivalentCommand command="claude-instances prune --yes" />
    </Frame>
  )
}

/** Confirms a Claude Code action that changes something, e.g. logging out. */
function ActionDialog({ name, action: id }: { name: string; action: ActionId }): ReactNode {
  const { runAction, login, running } = useStore()
  const [busy, submit] = useSubmit()
  const action = getAction(id)
  if (!action) return null
  const email = login[name]?.email
  const isRunning = (running[name]?.length ?? 0) > 0
  return (
    <Frame title={`${t(action.label)}: ${name}`} submitLabel={t(action.label)} danger busy={busy} onSubmit={() => void submit(() => runAction(name, id, true))}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t(action.confirm ?? '')}
      </Typography>
      {id === 'logout' && email && (
        <Typography variant="body2">
          {t('Account')}: <strong>{email}</strong>
        </Typography>
      )}
      {isRunning && <Alert severity="warning">{t('{name} is running now.', { name: commandFor(name) })}</Alert>}
      <EquivalentCommand command={actionCommand(commandFor(name), action)} />
    </Frame>
  )
}

function StartSessionDialog({ name, reason }: { name: string; reason: string }): ReactNode {
  const { startPlanSession, settings } = useStore()
  const [busy, submit] = useSubmit()
  return (
    <Frame
      title={`${t('Start the 5-hour session')}: ${name}`}
      submitLabel={t('Start anyway')}
      busy={busy}
      onSubmit={() => void submit(() => startPlanSession(name, true))}
    >
      <Alert severity="info">{t('Could not check whether a session is running.')} {tm(reason)}</Alert>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('This sends a tiny message with the cheapest model. If a session is running already, it only uses a little of it.')}
      </Typography>
      <EquivalentCommand command={startSessionCommand(name, settings.sessionMessage)} />
    </Frame>
  )
}

/** The folder rules link the folder to another instance. */
function WrongInstanceDialog({ name, linked, folder, options }: { name: string; linked: string; folder: string; options: StartOptions }): ReactNode {
  const { start, closeDialog, system } = useStore()
  const open = (n: string): void => {
    closeDialog()
    void start(n, { ...options, cwd: folder }, true)
  }
  return (
    <ChoiceDialog
      title={t('Open {name} instead?', { name: linked })}
      onClose={closeDialog}
      choices={[
        { label: t('Open {name} anyway', { name }), onClick: () => open(name) },
        { label: t('Open {name}', { name: linked }), main: true, onClick: () => open(linked) }
      ]}
    >
      <Typography variant="body2">
        {rich('Your folder rules link {folder} to {linked}, not to {name}.', {
          folder: <Mono>{tildePath(folder, system?.home)}</Mono>,
          linked: <Mono>{linked}</Mono>,
          name: <Mono>{name}</Mono>
        })}
      </Typography>
    </ChoiceDialog>
  )
}

export function Dialogs(): ReactNode {
  const { dialog, projects } = useStore()
  if (!dialog) return null
  switch (dialog.kind) {
    case 'create':
      return <CreateDialog from={dialog.from} />
    case 'rename':
      return <RenameDialog name={dialog.name} />
    case 'clone':
      return <CloneDialog name={dialog.name} />
    case 'delete':
      return <DeleteDialog names={dialog.names} />
    case 'start':
      return <StartDialog name={dialog.name} />
    case 'start-project': {
      const project = projects?.find((p) => p.id === dialog.id)
      return project ? <StartProjectDialog project={project} task={dialog.task} /> : null
    }
    case 'schedule': {
      const project = projects?.find((p) => p.id === dialog.id)
      return project ? <ScheduleDialog project={project} task={dialog.task} /> : null
    }
    case 'prune':
      return <PruneDialog />
    case 'action':
      return <ActionDialog name={dialog.name} action={dialog.action} />
    case 'start-session':
      return <StartSessionDialog name={dialog.name} reason={dialog.reason} />
    case 'wrong-instance':
      return <WrongInstanceDialog name={dialog.name} linked={dialog.linked} folder={dialog.folder} options={dialog.options} />
  }
}
