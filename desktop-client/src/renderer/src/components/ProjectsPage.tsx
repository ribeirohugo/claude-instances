import AddRounded from '@mui/icons-material/AddRounded'
import CreateNewFolderOutlined from '@mui/icons-material/CreateNewFolderOutlined'
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded'
import EditOutlined from '@mui/icons-material/EditOutlined'
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded'
import FolderCopyOutlined from '@mui/icons-material/FolderCopyOutlined'
import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined'
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded'
import ScheduleRounded from '@mui/icons-material/ScheduleRounded'
import TerminalRounded from '@mui/icons-material/TerminalRounded'
import TravelExploreRounded from '@mui/icons-material/TravelExploreRounded'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  Paper,
  Skeleton,
  Stack,
  TextField,
  Tooltip,
  Typography
} from '@mui/material'
import { useCallback, useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import { MAX_TASK } from '../../../shared/launch'
import { commandFor } from '../../../shared/names'
import { normalizeFolder } from '../../../shared/projects'
import type { GitInfo, LiveSession, ProjectInfo, ProjectScan, ProjectTask } from '../../../shared/types'
import { summary } from '../activity'
import { api } from '../api'
import { cleanError, relativeTime, tildePath } from '../format'
import { t, tn } from '../i18n'
import { useStore } from '../store'
import { ChoiceDialog, EmptyState, Mono, PageHeader, SessionChip } from './common'
import { ProjectSchedules } from './ProjectSchedules'

function GitLabel({ git }: { git: GitInfo }): ReactNode {
  return (
    <>
      {git.branch && <Chip size="small" variant="outlined" label={<bdi dir="ltr">{git.branch}</bdi>} sx={{ height: 20, maxWidth: 220 }} />}
      {git.remote && (
        <Typography variant="caption" noWrap sx={{ color: 'text.secondary' }}>
          <bdi dir="ltr">{git.remote}</bdi>
        </Typography>
      )}
    </>
  )
}

/** Enter saves, Shift+Enter starts a new line. */
function onEnter(save: () => void) {
  return (e: KeyboardEvent): void => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
    e.preventDefault()
    save()
  }
}

function TaskRow({ project, task }: { project: ProjectInfo; task: ProjectTask }): ReactNode {
  const { changeProjects, openDialog } = useStore()
  const [draft, setDraft] = useState<string | null>(null)
  const ids = { id: project.id, task: task.id }
  const save = async (): Promise<void> => {
    if (draft?.trim() && (await changeProjects({ kind: 'edit-task', ...ids, text: draft }))) setDraft(null)
  }
  return (
    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'flex-start', py: 0.25 }}>
      <Checkbox
        size="small"
        checked={task.done}
        onChange={(e) => void changeProjects({ kind: 'done-task', ...ids, done: e.target.checked })}
        slotProps={{ input: { 'aria-label': task.text } }}
      />
      {draft !== null ? (
        <>
          <TextField
            autoFocus
            fullWidth
            multiline
            size="small"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => (e.key === 'Escape' ? setDraft(null) : onEnter(() => void save())(e))}
            slotProps={{ htmlInput: { maxLength: MAX_TASK, 'aria-label': t('Task') } }}
          />
          <Button size="small" sx={{ mt: 0.5 }} onClick={() => setDraft(null)}>
            {t('Cancel')}
          </Button>
          <Button size="small" sx={{ mt: 0.5 }} disabled={!draft.trim()} onClick={() => void save()}>
            {t('Save')}
          </Button>
        </>
      ) : (
        <>
          <Box sx={{ flex: 1, minWidth: 0, pt: 0.9 }}>
            <Typography
              variant="body2"
              dir="auto"
              sx={{ textAlign: 'left', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', ...(task.done && { color: 'text.disabled', textDecoration: 'line-through' }) }}
            >
              {task.text}
            </Typography>
            {task.started && (
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {t('Started {when} with {name}', { when: relativeTime(new Date(task.started.at).toISOString(), true), name: commandFor(task.started.instance) })}
              </Typography>
            )}
          </Box>
          {!task.done && (
            <Tooltip title={t('Start with this task…')}>
              <span>
                <IconButton
                  size="small"
                  color="primary"
                  disabled={!project.exists}
                  aria-label={t('Start with this task…')}
                  onClick={() => openDialog({ kind: 'start-project', id: project.id, task: task.id })}
                >
                  <PlayArrowRounded fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          )}
          {!task.done && (
            <Tooltip title={t('Schedule this task…')}>
              <IconButton size="small" aria-label={t('Schedule this task…')} onClick={() => openDialog({ kind: 'schedule', id: project.id, task: task.id })}>
                <ScheduleRounded fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
          <Tooltip title={t('Edit')}>
            <IconButton size="small" aria-label={t('Edit')} onClick={() => setDraft(task.text)}>
              <EditOutlined fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title={t('Delete')}>
            <IconButton size="small" aria-label={t('Delete')} onClick={() => void changeProjects({ kind: 'remove-task', ...ids })}>
              <DeleteOutlineRounded fontSize="small" />
            </IconButton>
          </Tooltip>
        </>
      )}
    </Stack>
  )
}

function Tasks({ project }: { project: ProjectInfo }): ReactNode {
  const { changeProjects } = useStore()
  const [text, setText] = useState('')
  const add = async (): Promise<void> => {
    if (text.trim() && (await changeProjects({ kind: 'add-task', id: project.id, text }))) setText('')
  }
  // Done ones go last.
  const tasks = [...project.tasks.filter((x) => !x.done), ...project.tasks.filter((x) => x.done)]
  return (
    <Box sx={{ px: 2, pb: 2, pt: 1, borderTop: 1, borderColor: 'divider' }}>
      {tasks.length === 0 && (
        <Typography variant="body2" sx={{ color: 'text.secondary', py: 1 }}>
          {t('No tasks yet. Write what to do, and start an instance on it.')}
        </Typography>
      )}
      {tasks.map((x) => (
        <TaskRow key={x.id} project={project} task={x} />
      ))}
      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', mt: 1 }}>
        <TextField
          fullWidth
          multiline
          size="small"
          placeholder={t('New task')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onEnter(() => void add())}
          slotProps={{ htmlInput: { maxLength: MAX_TASK, 'aria-label': t('New task') } }}
        />
        <Button startIcon={<AddRounded />} disabled={!text.trim()} sx={{ flexShrink: 0, mt: 0.25 }} onClick={() => void add()}>
          {t('Add')}
        </Button>
      </Stack>
    </Box>
  )
}

function ProjectCard({ project, sessions, open, onToggle }: { project: ProjectInfo; sessions: LiveSession[]; open: boolean; onToggle: () => void }): ReactNode {
  const { system, openDialog, changeProjects, notify } = useStore()
  const [name, setName] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  const todo = project.tasks.filter((x) => !x.done).length
  const waits = project.schedules.filter((s) => s.run === null).length
  const doing = summary(sessions)
  const waiting = sessions.find((s) => s.state === 'waiting')
  const rename = async (): Promise<void> => {
    if (name?.trim() && (await changeProjects({ kind: 'rename', id: project.id, name }))) setName(null)
  }
  return (
    <Paper sx={{ border: 1, borderColor: 'divider' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 1, py: 1.25 }}>
        <IconButton size="small" onClick={onToggle} aria-expanded={open} aria-label={`${t('Tasks')}: ${project.name}`}>
          <ExpandMoreRounded sx={{ transition: 'transform 150ms', transform: open ? 'none' : 'rotate(-90deg)' }} />
        </IconButton>
        <Box sx={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={onToggle}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Typography noWrap sx={{ fontWeight: 600, flexShrink: 0, maxWidth: '50%' }}>
              {project.name}
            </Typography>
            {project.git && <GitLabel git={project.git} />}
            {!project.exists && (
              <Tooltip title={t('It was deleted or moved, or its disk is not connected.')}>
                <Chip size="small" variant="outlined" color="warning" label={t('Not found')} sx={{ height: 20 }} />
              </Tooltip>
            )}
            {sessions.length > 0 && <SessionChip state={doing.state} waitingFor={waiting?.waitingFor ?? null} idle={t('Open')} />}
          </Stack>
          <Typography variant="body2" noWrap sx={{ color: 'text.secondary' }}>
            <Mono>{tildePath(project.path, system?.home)}</Mono>
          </Typography>
        </Box>
        {waits > 0 && <Chip size="small" icon={<ScheduleRounded />} label={tn(waits, '{n} scheduled prompt', '{n} scheduled prompts')} onClick={onToggle} />}
        {todo > 0 && <Chip size="small" label={tn(todo, '{n} open task', '{n} open tasks')} onClick={onToggle} />}
        <Button
          size="small"
          variant="outlined"
          startIcon={<TerminalRounded />}
          disabled={!project.exists}
          sx={{ flexShrink: 0 }}
          onClick={() => openDialog({ kind: 'start-project', id: project.id })}
        >
          {t('Open in terminal')}
        </Button>
        <Tooltip title={t('Open folder')}>
          <span>
            <IconButton
              size="small"
              disabled={!project.exists}
              aria-label={t('Open folder')}
              onClick={() => void api.openPath(project.path).catch((e) => notify(cleanError(e), 'error'))}
            >
              <FolderOpenOutlined fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={t('Rename')}>
          <IconButton size="small" aria-label={t('Rename')} onClick={() => setName(project.name)}>
            <EditOutlined fontSize="small" />
          </IconButton>
        </Tooltip>
        <Tooltip title={t('Remove from the list')}>
          <IconButton size="small" aria-label={t('Remove from the list')} onClick={() => setRemoving(true)}>
            <DeleteOutlineRounded fontSize="small" />
          </IconButton>
        </Tooltip>
      </Stack>
      <Collapse in={open} unmountOnExit>
        <Tasks project={project} />
        <ProjectSchedules project={project} />
      </Collapse>

      {name !== null && (
        <ChoiceDialog
          title={t('Rename {name}', { name: project.name })}
          onClose={() => setName(null)}
          choices={[{ label: t('Save'), main: true, onClick: () => void rename() }]}
        >
          <TextField
            autoFocus
            fullWidth
            size="small"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={onEnter(() => void rename())}
            helperText={t('Only the name shown here. The folder keeps its own.')}
            slotProps={{ htmlInput: { maxLength: 100, 'aria-label': t('Name') } }}
          />
        </ChoiceDialog>
      )}
      {removing && (
        <ChoiceDialog
          title={t('Remove {name} from the list?', { name: project.name })}
          onClose={() => setRemoving(false)}
          choices={[{ label: t('Remove from the list'), main: true, danger: true, onClick: () => void changeProjects({ kind: 'remove', id: project.id }) }]}
        >
          <Typography variant="body2">{t('Its folder and files stay where they are. Its tasks and scheduled prompts are deleted.')}</Typography>
        </ChoiceDialog>
      )}
    </Paper>
  )
}

/** Looks for repositories, and adds the ones the user ticks. */
function ScanDialog({ onClose, onAdded }: { onClose: () => void; onAdded: (count: number) => void }): ReactNode {
  const { system, changeProjects } = useStore()
  /** Null: the folders the instances trust. */
  const [folder, setFolder] = useState<string | null>(null)
  const [scan, setScan] = useState<ProjectScan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string[]>([])

  useEffect(() => {
    let alive = true
    api.scanProjects(folder ?? undefined).then(
      (r) => {
        if (!alive) return
        setScan(r)
        setSelected(r.projects.filter((p) => !p.added).map((p) => p.path))
      },
      (err: unknown) => alive && setError(cleanError(err))
    )
    return () => {
      alive = false
    }
  }, [folder])

  const other = async (): Promise<void> => {
    const dir = await api.pickFolder(folder ?? undefined)
    if (!dir || dir === folder) return
    setScan(null)
    setError(null)
    setFolder(dir)
  }
  const add = async (): Promise<void> => {
    if (await changeProjects({ kind: 'add', paths: selected })) onAdded(selected.length)
  }
  const fresh = scan?.projects.filter((p) => !p.added).map((p) => p.path) ?? []

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle sx={{ fontWeight: 600 }}>{t('Scan for projects')}</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {folder
              ? t('The Git repositories in {folder}, up to three folders deep.', { folder: tildePath(folder, system?.home) })
              : t('The Git repositories in the folders your instances trust, up to three folders deep.')}
          </Typography>
          {error && <Alert severity="error">{error}</Alert>}
          {!scan && !error && <LinearProgress />}
          {scan?.partial && <Alert severity="warning">{t('There was too much to look at, so some projects may be missing. Scan a folder closer to them.')}</Alert>}
          {scan && scan.unreadable.length > 0 && (
            <Alert severity="warning">{t('The trusted folders of {names} could not be read.', { names: scan.unreadable.map(commandFor).join(', ') })}</Alert>
          )}
          {scan?.projects.length === 0 && <Typography variant="body2">{t('No Git repositories found.')}</Typography>}
          {scan && scan.projects.length > 0 && (
            <Paper sx={{ border: 1, borderColor: 'divider', maxHeight: 380, overflow: 'auto' }}>
              {fresh.length > 0 && (
                <Stack direction="row" sx={{ alignItems: 'center', px: 1, borderBottom: 1, borderColor: 'divider' }}>
                  <Checkbox
                    size="small"
                    checked={selected.length === fresh.length}
                    indeterminate={selected.length > 0 && selected.length < fresh.length}
                    onChange={(e) => setSelected(e.target.checked ? fresh : [])}
                    slotProps={{ input: { 'aria-label': t('Select all') } }}
                  />
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {t('Select all')}
                  </Typography>
                </Stack>
              )}
              {scan.projects.map((p) => (
                <Stack key={p.path} direction="row" sx={{ alignItems: 'center', px: 1, py: 0.5, borderBottom: 1, borderColor: 'divider', '&:last-of-type': { borderBottom: 0 } }}>
                  <Checkbox
                    size="small"
                    disabled={p.added}
                    checked={p.added || selected.includes(p.path)}
                    onChange={() => setSelected(selected.includes(p.path) ? selected.filter((x) => x !== p.path) : [...selected, p.path])}
                    slotProps={{ input: { 'aria-label': p.path } }}
                  />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <Typography variant="body2" noWrap sx={{ fontWeight: 600, flexShrink: 0, maxWidth: '50%' }}>
                        {p.name}
                      </Typography>
                      <GitLabel git={p.git} />
                    </Stack>
                    <Typography variant="caption" component="div" noWrap sx={{ color: 'text.secondary' }}>
                      <Mono>{tildePath(p.path, system?.home)}</Mono>
                      {p.instances.length > 0 && ` · ${t('Trusted by {names}', { names: p.instances.map(commandFor).join(', ') })}`}
                    </Typography>
                  </Box>
                  {p.added && <Chip size="small" variant="outlined" label={t('On the list already')} sx={{ height: 20 }} />}
                </Stack>
              ))}
            </Paper>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button startIcon={<FolderOpenOutlined />} onClick={() => void other()}>
          {t('Scan another folder…')}
        </Button>
        <Box sx={{ flex: 1 }} />
        <Button onClick={onClose}>{t('Cancel')}</Button>
        <Button variant="contained" disabled={selected.length === 0} onClick={() => void add()}>
          {tn(selected.length, 'Add {n} project', 'Add {n} projects')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

export function ProjectsPage(): ReactNode {
  const { projects, activity, query, changeProjects, notify, system } = useStore()
  const [scanning, setScanning] = useState(false)
  const [open, setOpen] = useState<string[]>([])
  const toggle = useCallback((id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id])), [])

  const addFolder = async (): Promise<void> => {
    const dir = await api.pickFolder()
    if (!dir) return
    const before = projects?.map((p) => p.id) ?? []
    const list = await changeProjects({ kind: 'add', paths: [dir] })
    if (!list) return
    const added = list.filter((p) => !before.includes(p.id))
    if (added.length === 0) notify(t('This folder is on the list already'), 'info')
    // Ready to write its first task.
    setOpen((o) => [...o, ...added.map((p) => p.id)])
  }

  const key = (path: string): string => normalizeFolder(path, system?.home ?? '', api.platform)
  const sessions = Object.values(activity).flat()
  const inside = (p: ProjectInfo): LiveSession[] => sessions.filter((s) => (key(s.cwd) + '/').startsWith(key(p.path) + '/'))
  const q = query.toLowerCase()
  const shown = (projects ?? [])
    .filter((p) => !q || [p.name, p.path, p.git?.branch, p.git?.remote, ...p.tasks.map((x) => x.text)].some((v) => v?.toLowerCase().includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name))

  const buttons = (
    <>
      <Button variant="outlined" startIcon={<TravelExploreRounded />} onClick={() => setScanning(true)}>
        {t('Scan…')}
      </Button>
      <Button variant="contained" startIcon={<CreateNewFolderOutlined />} onClick={() => void addFolder()}>
        {t('Add folder…')}
      </Button>
    </>
  )

  return (
    <Box sx={{ p: 3, maxWidth: 1400 }}>
      <PageHeader
        title={t('Projects')}
        subtitle={t('Your project folders and what there is to do in them. Open any instance there, with the model, effort and task you pick.')}
        actions={buttons}
      />
      {!projects ? (
        <Skeleton variant="rounded" height={200} />
      ) : shown.length === 0 ? (
        <Paper sx={{ border: 1, borderColor: 'divider' }}>
          <EmptyState icon={<FolderCopyOutlined />} title={projects.length === 0 ? t('No projects yet') : t('Nothing matches your search.')}>
            {projects.length === 0 && t('Scan the folders your instances trust for Git repositories, or add any folder yourself.')}
          </EmptyState>
        </Paper>
      ) : (
        <Stack spacing={1.25}>
          {shown.map((p) => (
            <ProjectCard key={p.id} project={p} sessions={inside(p)} open={open.includes(p.id)} onToggle={() => toggle(p.id)} />
          ))}
        </Stack>
      )}
      {scanning && (
        <ScanDialog
          onClose={() => setScanning(false)}
          onAdded={(count) => {
            setScanning(false)
            notify(tn(count, 'Added {n} project', 'Added {n} projects'), 'success')
          }}
        />
      )}
    </Box>
  )
}
