import AddRounded from '@mui/icons-material/AddRounded'
import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined'
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded'
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Link,
  MenuItem,
  Paper,
  Select,
  Skeleton,
  Stack,
  TextField,
  Tooltip,
  Typography
} from '@mui/material'
import { useEffect, useState, type ReactNode } from 'react'
import { LIBRARY_FOLDERS, LIBRARY_KINDS, libraryNameProblem, statesFor, type LibraryKind, type LibraryState } from '../../../shared/library'
import type { Library, LibraryItem } from '../../../shared/types'
import { api } from '../api'
import { forgetDraft } from '../drafts'
import { cleanError, tildePath } from '../format'
import { dateLocale, msg, t, tm, tn } from '../i18n'
import { useStore } from '../store'
import { BackIcon, ChoiceDialog, EmptyState, InstanceAvatar, Mono, PageHeader } from './common'
import { ConfigEditor } from './ConfigEditor'

const TITLES: Record<LibraryKind, string> = { skill: msg('Skills'), agent: msg('Agents'), command: msg('Commands') }
const NEW: Record<LibraryKind, string> = { skill: msg('New skill'), agent: msg('New agent'), command: msg('New command') }
const STATES: Record<LibraryState, string> = {
  on: msg('On'),
  'name-only': msg('Name only'),
  'user-invocable-only': msg('Only when you type it'),
  off: msg('Off')
}
const HINT = msg('The description at the top says when to use it, and is in the context of every session. The text below it is loaded only when it is used.')

function tokens(n: number): string {
  return tn(n, '~{n} token', '~{n} tokens', { n: n.toLocaleString(dateLocale()) })
}

/** One of them, and the instance it is in. */
interface Row extends LibraryItem {
  instance: string
}

const total = (items: LibraryItem[]): number => items.reduce((sum, i) => sum + i.tokens, 0)

/** One that cannot be read does not hide the others. */
async function readAll(names: string[]): Promise<{ libraries: Record<string, Library>; errors: string[] }> {
  const libraries: Record<string, Library> = {}
  const errors: string[] = []
  await Promise.all(
    names.map(async (n) => {
      try {
        libraries[n] = await api.getLibrary(n)
      } catch (err) {
        errors.push(`${n}: ${cleanError(err)}`)
      }
    })
  )
  return { libraries, errors }
}

/** Asks for the name and the description of a new one, and where to when there is a choice. The editor then opens for the rest. */
function NewDialog({
  instances,
  kind,
  onClose,
  onCreated
}: {
  instances: string[]
  kind: LibraryKind
  onClose: () => void
  onCreated: (instance: string, file: string) => void
}): ReactNode {
  const [instance, setInstance] = useState(instances[0])
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const problem = name ? libraryNameProblem(name) : null
  const ready = !!name && !problem && !!description.trim() && !busy

  const create = async (): Promise<void> => {
    setBusy(true)
    try {
      onCreated(instance, await api.createLibraryItem(instance, kind, name, description))
    } catch (err) {
      setError(cleanError(err))
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) void create()
        }}
      >
        <DialogTitle sx={{ fontWeight: 600 }}>{t(NEW[kind])}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {instances.length > 1 && (
              <TextField
                select
                size="small"
                label={t('Instance')}
                value={instance}
                onChange={(e) => {
                  setInstance(e.target.value)
                  setError(null)
                }}
              >
                {instances.map((n) => (
                  <MenuItem key={n} value={n}>
                    {n}
                  </MenuItem>
                ))}
              </TextField>
            )}
            <TextField
              autoFocus
              size="small"
              label={t('Name')}
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setError(null)
              }}
              error={!!problem}
              helperText={problem && tm(problem)}
              slotProps={{ htmlInput: { dir: 'ltr', spellCheck: false } }}
            />
            <TextField
              size="small"
              multiline
              minRows={2}
              label={t('Description')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              helperText={t('Says when to use it. Keep it short: it is in the context of every session.')}
            />
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button type="submit" variant="contained" disabled={!ready}>
            {t('Create')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}

/**
 * The skills, agents and commands of one instance, or of every one
 * and main, with an editor for each.
 */
export function LibraryView({ instance: fixed }: { instance?: string }): ReactNode {
  const { active, instances, query, system, notify } = useStore()
  const [libraries, setLibraries] = useState<Record<string, Library> | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  const [filter, setFilter] = useState('')
  const [open, setOpen] = useState<{ instance: string; file: string } | null>(null)
  const [creating, setCreating] = useState<LibraryKind | null>(null)
  const [deleting, setDeleting] = useState<Row | null>(null)
  const [busy, setBusy] = useState(false)

  const names = fixed ? [fixed] : active.map((i) => i.name)
  // A string, so that a new list with the same names is no reason to read them again.
  const wanted = names.join(' ')
  // Again when the editor closes, and when the window is back: they can change outside the app.
  useEffect(() => {
    if (open) return
    let alive = true
    const load = (): void =>
      void readAll(wanted.split(' ').filter(Boolean)).then((r) => {
        if (!alive) return
        setLibraries(r.libraries)
        setErrors(r.errors)
      })
    load()
    window.addEventListener('focus', load)
    return () => {
      alive = false
      window.removeEventListener('focus', load)
    }
  }, [wanted, open])

  const change = async (instance: string, work: () => Promise<Library>): Promise<boolean> => {
    setBusy(true)
    try {
      const library = await work()
      setLibraries((all) => ({ ...all, [instance]: library }))
      return true
    } catch (err) {
      notify(cleanError(err), 'error')
      return false
    } finally {
      setBusy(false)
    }
  }

  const remove = async (item: Row): Promise<void> => {
    setDeleting(null)
    if (!(await change(item.instance, () => api.deleteLibraryItem(item.instance, item.file)))) return
    forgetDraft(item.instance, item.file)
    notify(t('Deleted {names}', { names: item.name }), 'success')
  }

  if (open) {
    return (
      <Stack spacing={1.5}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Button size="small" startIcon={<BackIcon />} onClick={() => setOpen(null)}>
            {t('Skills & agents')}
          </Button>
          {!fixed && <Chip size="small" label={open.instance} />}
        </Stack>
        {/* Claude Code notices a change in these files on its own, so running is no concern. */}
        <ConfigEditor
          key={`${open.instance}/${open.file}`}
          name={open.instance}
          file={open.file}
          hint={HINT}
          running={false}
        />
      </Stack>
    )
  }
  if (!libraries || instances === null) return <Skeleton variant="rounded" height={200} />
  if (names.length === 0) return <EmptyState icon={<AutoAwesomeOutlined />} title={t('Nothing here')} />

  // The one that was picked can be gone since.
  const picked = names.includes(filter) ? filter : ''
  const shown = (picked ? [picked] : names).filter((n) => libraries[n])
  const single = shown.length === 1
  const all: Row[] = shown.flatMap((n) => libraries[n].items.map((i) => ({ ...i, instance: n }))).sort((a, b) => a.name.localeCompare(b.name))
  // The search box is above every page, but the tab of an instance shows all it has.
  const words = fixed ? '' : query.trim().toLowerCase()
  const rows = words ? all.filter((i) => `${i.name} ${i.description} ${i.instance}`.toLowerCase().includes(words)) : all

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start' }}>
        <Box sx={{ flex: 1 }}>
          {/* Each instance has a context of its own, so a sum of several means nothing. */}
          {single && <Typography variant="subtitle2">{t('{tokens} in every session', { tokens: tokens(total(all)) })}</Typography>}
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t(
              'Claude Code lists these with their descriptions in the context of every session, and loads the rest of each only when it is used. The numbers are estimates, and do not count plugins, projects or what is built in.'
            )}
          </Typography>
        </Box>
        {names.length > 1 && (
          <Select
            size="small"
            displayEmpty
            value={picked}
            onChange={(e) => setFilter(e.target.value)}
            sx={{ minWidth: 200, fontSize: 13 }}
            slotProps={{ input: { 'aria-label': t('Instance') } }}
          >
            <MenuItem value="">{t('All instances')}</MenuItem>
            {names.map((n) => (
              <MenuItem key={n} value={n}>
                {n}
              </MenuItem>
            ))}
          </Select>
        )}
      </Stack>

      {errors.map((e) => (
        <Alert key={e} severity="error">
          {e}
        </Alert>
      ))}

      {words && rows.length === 0 && (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {t('Nothing matches your search.')}
        </Typography>
      )}

      {LIBRARY_KINDS.map((kind) => {
        const items = rows.filter((i) => i.kind === kind)
        if (words && items.length === 0) return null
        const linked = shown.filter((n) => libraries[n].links[kind])
        return (
          <Paper key={kind} sx={{ border: 1, borderColor: 'divider' }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 2, py: 1 }}>
              <Typography variant="subtitle2" sx={{ flex: 1 }}>
                {t(TITLES[kind])}
                {items.length > 0 && (
                  <Typography component="span" variant="caption" sx={{ color: 'text.secondary' }}>
                    {' '}
                    · {items.length}
                    {single && ` · ${tokens(total(items))}`}
                  </Typography>
                )}
              </Typography>
              <Button size="small" startIcon={<AddRounded />} disabled={linked.length === shown.length || busy} onClick={() => setCreating(kind)}>
                {t(NEW[kind])}
              </Button>
            </Stack>
            {linked.map((n) => (
              <Alert key={n} severity="info" sx={{ mx: 2, mb: 1 }}>
                {!single && `${n}: `}
                {tm(`${LIBRARY_FOLDERS[kind]} is a link to ${tildePath(libraries[n].links[kind]!, system?.home)}. Change it there`)}
              </Alert>
            ))}
            {items.map((item) => (
              <Stack
                key={`${item.instance}/${item.file}`}
                direction="row"
                spacing={1.5}
                sx={{ alignItems: 'center', px: 2, py: 1, borderTop: 1, borderColor: 'divider' }}
              >
                {!fixed && !picked && (
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', width: 170, flexShrink: 0 }}>
                    <InstanceAvatar name={item.instance} size={24} />
                    <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap title={item.instance}>
                      {item.instance}
                    </Typography>
                  </Stack>
                )}
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <Link
                      component="button"
                      underline="hover"
                      onClick={() => setOpen({ instance: item.instance, file: item.file })}
                      sx={{ textAlign: 'start', minWidth: 0 }}
                    >
                      <Mono sx={{ wordBreak: 'break-all' }}>{item.name}</Mono>
                    </Link>
                    {item.manual && item.state === 'on' && <Chip size="small" variant="outlined" label={t(STATES['user-invocable-only'])} />}
                  </Stack>
                  <Typography
                    variant="caption"
                    title={item.description}
                    sx={{ color: 'text.secondary', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}
                  >
                    <bdi>{item.description}</bdi>
                  </Typography>
                  {item.ignored && (
                    <Typography variant="caption" component="div" sx={{ color: 'warning.main' }}>
                      {t('Claude Code ignores it: an agent needs a name and a description at the top of its file.')}
                    </Typography>
                  )}
                </Box>
                <Typography variant="caption" sx={{ color: item.tokens ? 'text.secondary' : 'text.disabled', whiteSpace: 'nowrap' }}>
                  {item.tokens ? tokens(item.tokens) : '—'}
                </Typography>
                <Select
                  size="small"
                  value={item.state}
                  disabled={busy || item.ignored}
                  onChange={(e) => void change(item.instance, () => api.setLibraryState(item.instance, item.file, e.target.value))}
                  sx={{ width: 190, flexShrink: 0, fontSize: 13 }}
                  slotProps={{ input: { 'aria-label': single ? item.name : `${item.name} (${item.instance})` } }}
                >
                  {statesFor(kind).map((s) => (
                    <MenuItem key={s} value={s}>
                      {t(STATES[s])}
                    </MenuItem>
                  ))}
                </Select>
                <Tooltip title={t('Delete')}>
                  <span>
                    <IconButton
                      size="small"
                      disabled={busy || linked.includes(item.instance)}
                      aria-label={t('Delete {name}', { name: item.name })}
                      onClick={() => setDeleting(item)}
                    >
                      <DeleteOutlineRounded fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              </Stack>
            ))}
          </Paper>
        )
      })}

      {creating && (
        <NewDialog
          instances={shown.filter((n) => !libraries[n].links[creating])}
          kind={creating}
          onClose={() => setCreating(null)}
          onCreated={(instance, file) => {
            setCreating(null)
            setOpen({ instance, file })
          }}
        />
      )}
      {deleting && (
        <ChoiceDialog
          title={t('Delete {name}', { name: deleting.name })}
          onClose={() => setDeleting(null)}
          choices={[{ label: t('Delete'), main: true, danger: true, onClick: () => void remove(deleting) }]}
        >
          {!single && <Chip size="small" label={deleting.instance} sx={{ alignSelf: 'flex-start' }} />}
          <Typography variant="body2">
            {deleting.link
              ? t('It is a link to another place. Only the link is deleted.')
              : deleting.kind === 'skill'
                ? t('Its folder, with every file in it, moves to the trash of your computer.')
                : t('Its file moves to the trash of your computer.')}
          </Typography>
        </ChoiceDialog>
      )}
    </Stack>
  )
}

/** Those of every instance, in the sidebar. */
export function LibraryPage(): ReactNode {
  return (
    <Box sx={{ p: 3, maxWidth: 1400 }}>
      <PageHeader
        title={t('Skills & agents')}
        subtitle={t('The skills, agents and commands of your main Claude Code and of each instance. Every instance has its own.')}
      />
      <LibraryView />
    </Box>
  )
}
