// Conversations Claude Code kept for each instance: list, search, read,
// continue in a terminal and delete. Everything goes through
// `claude-instances sessions`.

import CallSplitRounded from '@mui/icons-material/CallSplitRounded'
import ChatBubbleOutlineRounded from '@mui/icons-material/ChatBubbleOutlineRounded'
import CloseRounded from '@mui/icons-material/CloseRounded'
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded'
import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined'
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded'
import RefreshRounded from '@mui/icons-material/RefreshRounded'
import SearchRounded from '@mui/icons-material/SearchRounded'
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Drawer,
  FormControlLabel,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Select,
  Skeleton,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography
} from '@mui/material'
import { alpha } from '@mui/material/styles'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { LiveSession, SessionEntry, SessionInfo, SessionTranscript } from '../../../shared/types'
import { api } from '../api'
import { absoluteTime, formatSize, relativeTime, tildePath } from '../format'
import { dateLocale, rich, t, tn } from '../i18n'
import { useStore } from '../store'
import { MONO } from '../theme'
import { cleanError, CopyButton, EmptyState, InstanceAvatar, Mono, PageHeader, SessionChip } from './common'
import { CliMissing } from './InstancesPage'

/** How many entries the viewer shows before "Show earlier". */
const PAGE = 300

function shortId(id: string): string {
  return id.slice(0, 8)
}

/** Keeps the end of a path, which tells more than its start. */
export function clipStart(text: string, max: number): string {
  return text.length <= max ? text : '…' + text.slice(text.length - max + 1)
}

export function resumeCommand(s: SessionInfo): string {
  return `claude-instances sessions resume ${s.instance} ${shortId(s.id)}`
}

function sessionMatches(s: SessionInfo, q: string): boolean {
  if (!q) return true
  const t = q.toLowerCase()
  return [s.title, s.firstPrompt, s.lastPrompt, s.cwd, s.instance, s.id].some((v) => v.toLowerCase().includes(t))
}

/** Can this instance start a terminal? Removed ones have no command. */
function useCanResume(): (instance: string) => boolean {
  const { instances } = useStore()
  return (name) => !!instances?.some((i) => i.name === name && !i.removed)
}

// ---- list -------------------------------------------------------------------------

export function SessionsView({ instance }: { instance?: string }): ReactNode {
  const { query, system, notify, instances, activity } = useStore()
  const openNow = (s: SessionInfo): LiveSession | undefined => activity[s.instance]?.find((a) => a.id === s.id)
  const [filter, setFilter] = useState(instance ?? '')
  const [searchText, setSearchText] = useState('')
  const [search, setSearch] = useState('')
  const [list, setList] = useState<SessionInfo[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [reloads, setReloads] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<SessionInfo | null>(null)
  const [toDelete, setToDelete] = useState<SessionInfo | null>(null)
  const canResume = useCanResume()
  const fixed = instance !== undefined

  useEffect(() => {
    let alive = true
    api.listSessions({ instance: filter || undefined, search: search || undefined }).then(
      (l) => {
        if (!alive) return
        setList(l)
        setError(null)
        setLoading(false)
      },
      (err) => {
        if (!alive) return
        setError(cleanError(err))
        setLoading(false)
      }
    )
    return () => {
      alive = false
    }
  }, [filter, search, reloads])

  /** Changes what is listed; the effect above loads it. */
  const requery = (change: () => void): void => {
    setLoading(true)
    change()
  }
  const load = (): void => requery(() => setReloads((n) => n + 1))
  const applySearch = (text: string): void => {
    if (text !== search) requery(() => setSearch(text))
  }

  const rows = useMemo(() => (list ?? []).filter((s) => sessionMatches(s, query)), [list, query])
  const owners = useMemo(() => (instances ?? []).filter((i) => !i.removed || (list ?? []).some((s) => s.instance === i.name)), [instances, list])

  const resume = async (s: SessionInfo, fork = false): Promise<void> => {
    try {
      await api.resumeSession(s.instance, s.id, s.cwd, fork)
      notify(fork ? t('Opened a copy of the session in a new terminal') : t('Opened the session in a new terminal'), 'success')
    } catch (err) {
      notify(cleanError(err), 'error')
    }
  }

  return (
    <>
      <Stack direction="row" spacing={1.5} sx={{ mb: 2, alignItems: 'center', flexWrap: 'wrap', rowGap: 1.5 }}>
        <TextField
          size="small"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') applySearch(searchText.trim())
            if (e.key === 'Escape') {
              setSearchText('')
              applySearch('')
            }
          }}
          placeholder={t('Search inside conversations, then press Enter')}
          sx={{ flex: 1, minWidth: 280 }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchRounded fontSize="small" />
                </InputAdornment>
              ),
              endAdornment: search ? (
                <InputAdornment position="end">
                  <IconButton
                    size="small"
                    aria-label={t('Clear search')}
                    onClick={() => {
                      setSearchText('')
                      applySearch('')
                    }}
                  >
                    <CloseRounded fontSize="small" />
                  </IconButton>
                </InputAdornment>
              ) : undefined
            }
          }}
        />
        {!fixed && (
          <Select size="small" value={filter} displayEmpty onChange={(e) => requery(() => setFilter(e.target.value))} sx={{ minWidth: 180 }}>
            <MenuItem value="">{t('All instances')}</MenuItem>
            {owners.map((i) => (
              <MenuItem key={i.name} value={i.name}>
                {i.name}
                {i.removed ? ` (${t('removed')})` : ''}
              </MenuItem>
            ))}
          </Select>
        )}
        <Tooltip title={t('Reload')}>
          <span>
            <IconButton onClick={load} disabled={loading}>
              {loading ? <CircularProgress size={18} /> : <RefreshRounded fontSize="small" />}
            </IconButton>
          </span>
        </Tooltip>
      </Stack>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      <Paper sx={{ border: 1, borderColor: 'divider', overflow: 'hidden' }}>
        {list !== null && rows.length === 0 ? (
          <EmptyState icon={<ChatBubbleOutlineRounded />} title={search || query ? t('No matching sessions') : t('No sessions yet')}>
            {search
              ? t('No conversation mentions "{text}".', { text: search })
              : query
                ? t('Nothing matches your search.')
                : t('Conversations show up here once you have used Claude Code with this instance.')}
          </EmptyState>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  {!fixed && <TableCell>{t('Instance')}</TableCell>}
                  <TableCell>{t('Conversation')}</TableCell>
                  <TableCell>{t('Folder')}</TableCell>
                  <TableCell>{t('Updated')}</TableCell>
                  <TableCell align="right">{t('Size')}</TableCell>
                  <TableCell align="right">{t('Actions')}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {list === null
                  ? [0, 1, 2].map((k) => (
                      <TableRow key={k}>
                        {(fixed ? [320, 160, 90, 50, 80] : [90, 320, 160, 90, 50, 80]).map((w, j) => (
                          <TableCell key={j}>
                            <Skeleton width={w} />
                          </TableCell>
                        ))}
                      </TableRow>
                    ))
                  : rows.map((s) => (
                      <TableRow key={`${s.instance}/${s.id}`} hover sx={{ cursor: 'pointer' }} onClick={() => setOpen(s)}>
                        {!fixed && (
                          <TableCell>
                            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                              <InstanceAvatar name={s.instance} size={24} />
                              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                {s.instance}
                              </Typography>
                            </Stack>
                          </TableCell>
                        )}
                        <TableCell sx={{ maxWidth: 520 }}>
                          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                            <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                              {s.title ? <bdi>{s.title}</bdi> : <em>{t('Untitled')}</em>}
                            </Typography>
                            {(s.live || openNow(s)) && <SessionChip state={openNow(s)?.state ?? 'idle'} waitingFor={openNow(s)?.waitingFor ?? null} idle={t('Open')} />}
                          </Stack>
                          <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }} noWrap>
                            {s.snippet !== undefined ? (
                              <>
                                <b>{tn(s.matches ?? 0, '{n} match', '{n} matches')}:</b> <bdi>{s.snippet}</bdi>
                              </>
                            ) : (
                              <bdi>{s.lastPrompt || s.firstPrompt}</bdi>
                            )}
                          </Typography>
                        </TableCell>
                        <TableCell sx={{ maxWidth: 260 }}>
                          <Tooltip title={s.cwd}>
                            <Mono sx={{ fontSize: 12, display: 'block', whiteSpace: 'nowrap' }}>{clipStart(tildePath(s.cwd, system?.home), 34)}</Mono>
                          </Tooltip>
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                          <Tooltip title={absoluteTime(s.updated)}>
                            <span>{relativeTime(s.updated)}</span>
                          </Tooltip>
                        </TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          {formatSize(s.sizeBytes)}
                        </TableCell>
                        <TableCell align="right" onClick={(e) => e.stopPropagation()} sx={{ whiteSpace: 'nowrap' }}>
                          <Tooltip title={canResume(s.instance) ? t('Continue in a terminal') : t('Restore the instance to continue its sessions')}>
                            <span>
                              <IconButton size="small" color="primary" disabled={!canResume(s.instance)} onClick={() => void resume(s)}>
                                <PlayArrowRounded fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                          <Tooltip title={s.live ? t('Close it in {ai} first', { ai: 'Claude Code' }) : t('Delete')}>
                            <span>
                              <IconButton size="small" disabled={s.live} onClick={() => setToDelete(s)}>
                                <DeleteOutlineRounded fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                        </TableCell>
                      </TableRow>
                    ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Paper>
      {list !== null && rows.length > 0 && (
        <Typography variant="caption" sx={{ color: 'text.disabled', display: 'block', mt: 1 }}>
          {search
            ? tn(rows.length, '{n} session mentioning "{text}".', '{n} sessions mentioning "{text}".', { text: search })
            : tn(rows.length, '{n} session.', '{n} sessions.')}{' '}
          {t('Click one to read it.')}
        </Typography>
      )}

      <SessionViewer
        session={open}
        onClose={() => setOpen(null)}
        onResume={(s, fork) => void resume(s, fork)}
        onDelete={(s) => setToDelete(s)}
        canResume={open ? canResume(open.instance) : false}
      />
      <DeleteSessionDialog
        session={toDelete}
        onClose={() => setToDelete(null)}
        onDeleted={(s) => {
          setToDelete(null)
          if (open?.id === s.id) setOpen(null)
          setList((l) => l?.filter((x) => !(x.id === s.id && x.instance === s.instance)) ?? null)
        }}
      />
    </>
  )
}

export function SessionsPage(): ReactNode {
  return (
    <Box sx={{ p: 3, maxWidth: 1400 }}>
      <PageHeader
        title={t('Sessions')}
        subtitle={rich(
          'The conversations Claude Code kept for each instance, newest first. Read them, continue one in a terminal (it opens in the folder the session ran in), or delete the ones you no longer need. Same as {command}.',
          { command: <Mono>claude-instances sessions</Mono> }
        )}
      />
      <CliMissing />
      <SessionsView />
    </Box>
  )
}

// ---- delete ----------------------------------------------------------------------------

function DeleteSessionDialog({
  session,
  onClose,
  onDeleted
}: {
  session: SessionInfo | null
  onClose: () => void
  onDeleted: (s: SessionInfo) => void
}): ReactNode {
  const { notify } = useStore()
  const [busy, setBusy] = useState(false)
  const remove = async (): Promise<void> => {
    if (!session) return
    setBusy(true)
    try {
      const run = await api.deleteSessions(session.instance, [session.id])
      if (run.exitCode === 0) {
        notify(t('Session deleted'), 'success')
        onDeleted(session)
      } else {
        notify(cleanError(new Error((run.stderr || run.stdout).replace(/^claude-instances:\s*/, '').trim())), 'error')
      }
    } catch (err) {
      notify(cleanError(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={session !== null} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{t('Delete this session?')}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ mb: 1.5 }}>
          <b>
            <bdi>{session?.title}</bdi>
          </b>
        </Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {rich('The conversation of {name}, its file checkpoints and its subagent transcripts are deleted for good. It can no longer be continued with {option}.', {
            name: <b>{session?.instance}</b>,
            option: <Mono>--resume</Mono>
          })}
        </Typography>
        {session && (
          <Box sx={{ mt: 2 }}>
            <Mono sx={{ fontSize: 12, color: 'text.secondary' }}>
              claude-instances sessions rm {session.instance} {shortId(session.id)}
            </Mono>
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          {t('Cancel')}
        </Button>
        <Button
          color="error"
          variant="contained"
          disabled={busy}
          onClick={() => void remove()}
          startIcon={busy ? <CircularProgress size={14} color="inherit" /> : undefined}
        >
          {t('Delete')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

// ---- viewer ------------------------------------------------------------------------------

function entryVisible(e: SessionEntry, tools: boolean, thinking: boolean): boolean {
  if (e.kind === 'tool-call' || e.kind === 'tool-result') return tools
  if (e.kind === 'thinking') return thinking
  return true
}

function time(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString(dateLocale(), { dateStyle: 'short', timeStyle: 'short' }) : ''
}

function EntryView({ e }: { e: SessionEntry }): ReactNode {
  // Each paragraph in the direction of its own language.
  const text = { unicodeBidi: 'plaintext', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 13.5, lineHeight: 1.6 } as const
  switch (e.kind) {
    case 'prompt':
      return (
        <Box sx={{ alignSelf: 'flex-end', maxWidth: '85%' }}>
          <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', textAlign: 'right', mb: 0.25 }}>
            {t('You')} · {time(e.time)}
          </Typography>
          <Box
            sx={{
              px: 1.75,
              py: 1.25,
              borderRadius: 2,
              bgcolor: (t) => alpha(t.palette.primary.main, t.palette.mode === 'dark' ? 0.2 : 0.1),
              ...text
            }}
          >
            {e.text}
          </Box>
        </Box>
      )
    case 'reply':
      return (
        <Box sx={{ maxWidth: '95%' }}>
          <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.25 }}>
            Claude · {time(e.time)}
          </Typography>
          <Box sx={{ px: 1.75, py: 1.25, borderRadius: 2, border: 1, borderColor: 'divider', bgcolor: 'background.paper', ...text }}>{e.text}</Box>
        </Box>
      )
    case 'thinking':
      return (
        <Box sx={{ pl: 1.5, borderLeft: 2, borderColor: 'divider', color: 'text.secondary', fontStyle: 'italic', ...text, fontSize: 12.5 }}>
          {e.text}
        </Box>
      )
    case 'tool-call':
    case 'tool-result':
      return (
        <Box
          dir="ltr"
          sx={{
            fontFamily: MONO,
            fontSize: 12,
            px: 1.25,
            py: 0.75,
            borderRadius: 1,
            bgcolor: 'shell.code',
            color: e.isError ? 'error.main' : 'text.secondary',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-all',
            maxHeight: 220,
            overflow: 'auto'
          }}
        >
          {e.kind === 'tool-call' ? `▶ ${e.tool ?? t('tool')}: ` : e.isError ? `✗ ${t('error')}: ` : '◀ '}
          {e.text}
          {e.truncated ? ' …' : ''}
        </Box>
      )
    case 'command':
      return (
        <Box sx={{ alignSelf: 'flex-end' }}>
          <Mono sx={{ fontSize: 12.5, color: 'primary.main' }}>{e.text}</Mono>
        </Box>
      )
    case 'command-output':
      return (
        <Typography variant="caption" sx={{ color: 'text.secondary', alignSelf: 'flex-end', whiteSpace: 'pre-wrap' }}>
          {e.text}
        </Typography>
      )
    case 'summary':
      return (
        <Alert severity="info" variant="outlined" sx={{ py: 0 }}>
          {t('Earlier messages were compacted into a summary.')}
        </Alert>
      )
    default:
      return (
        <Typography variant="caption" sx={{ color: 'text.disabled', textAlign: 'center', display: 'block' }}>
          {e.text}
        </Typography>
      )
  }
}

function SessionViewer({
  session,
  onClose,
  onResume,
  onDelete,
  canResume
}: {
  session: SessionInfo | null
  onClose: () => void
  onResume: (s: SessionInfo, fork: boolean) => void
  onDelete: (s: SessionInfo) => void
  canResume: boolean
}): ReactNode {
  return (
    <Drawer
      anchor="right"
      open={session !== null}
      onClose={onClose}
      slotProps={{ paper: { sx: { width: { xs: '100%', md: 760 }, maxWidth: '100%' } } }}
    >
      {session && (
        <ViewerBody
          key={`${session.instance}/${session.id}`}
          session={session}
          onClose={onClose}
          onResume={onResume}
          onDelete={onDelete}
          canResume={canResume}
        />
      )}
    </Drawer>
  )
}

function ViewerBody({
  session,
  onClose,
  onResume,
  onDelete,
  canResume
}: {
  session: SessionInfo
  onClose: () => void
  onResume: (s: SessionInfo, fork: boolean) => void
  onDelete: (s: SessionInfo) => void
  canResume: boolean
}): ReactNode {
  const { system, notify } = useStore()
  const [transcript, setTranscript] = useState<SessionTranscript | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tools, setTools] = useState(false)
  const [thinking, setThinking] = useState(false)
  const [shown, setShown] = useState(PAGE)

  useEffect(() => {
    let alive = true
    api.readSession(session.instance, session.id).then(
      (t) => alive && setTranscript(t),
      (err) => alive && setError(cleanError(err))
    )
    return () => {
      alive = false
    }
  }, [session])

  const visible = useMemo(() => (transcript?.entries ?? []).filter((e) => entryVisible(e, tools, thinking)), [transcript, tools, thinking])
  const hidden = Math.max(0, visible.length - shown)
  const messages = (transcript?.entries ?? []).filter((e) => e.kind === 'prompt' || e.kind === 'reply').length
  const s = transcript?.session ?? session

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Box sx={{ p: 2.5, pb: 1.5, borderBottom: 1, borderColor: 'divider' }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <InstanceAvatar name={s.instance} size={36} />
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="h6" sx={{ lineHeight: 1.3 }}>
              <bdi>{s.title || t('Untitled')}</bdi>
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }} noWrap>
              {s.instance} · <Mono sx={{ fontSize: 12.5 }}>{tildePath(s.cwd, system?.home)}</Mono>
              {s.gitBranch && s.gitBranch !== 'HEAD' ? ` · ${s.gitBranch}` : ''}
            </Typography>
            <Typography variant="caption" sx={{ color: 'text.disabled' }}>
              {s.started ? `${t('Started {time}', { time: absoluteTime(s.started) })} · ` : ''}
              {t('updated {when}', { when: relativeTime(s.updated, true) })} · {formatSize(s.sizeBytes)}
              {transcript ? ` · ${tn(messages, '{n} message', '{n} messages')}` : ''}
            </Typography>
          </Box>
          <IconButton onClick={onClose} aria-label={t('Close')}>
            <CloseRounded />
          </IconButton>
        </Stack>
        <Stack direction="row" spacing={1} sx={{ mt: 1.5, alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
          <Tooltip title={canResume ? t('Opens a terminal in {folder}', { folder: s.cwd }) : t('Restore the instance to continue its sessions')}>
            <span>
              <Button variant="contained" size="small" startIcon={<PlayArrowRounded />} disabled={!canResume} onClick={() => onResume(s, false)}>
                {t('Continue')}
              </Button>
            </span>
          </Tooltip>
          <Tooltip title={t('Continue in a new session; this one stays as it is')}>
            <span>
              <Button size="small" startIcon={<CallSplitRounded />} disabled={!canResume} onClick={() => onResume(s, true)}>
                {t('Fork')}
              </Button>
            </span>
          </Tooltip>
          <Tooltip title={t('Open the folder it ran in')}>
            <IconButton size="small" onClick={() => void api.openPath(s.cwd).catch((e) => notify(cleanError(e), 'error'))}>
              <FolderOpenOutlined fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title={s.live ? t('Close it in {ai} first', { ai: 'Claude Code' }) : t('Delete')}>
            <span>
              <IconButton size="small" disabled={s.live} onClick={() => onDelete(s)}>
                <DeleteOutlineRounded fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Box sx={{ flex: 1 }} />
          <FormControlLabel
            control={<Switch size="small" checked={tools} onChange={(e) => setTools(e.target.checked)} />}
            label={t('Tools')}
            slotProps={{ typography: { variant: 'body2' } }}
          />
          <FormControlLabel
            control={<Switch size="small" checked={thinking} onChange={(e) => setThinking(e.target.checked)} />}
            label={t('Thinking')}
            slotProps={{ typography: { variant: 'body2' } }}
          />
        </Stack>
        <Stack direction="row" spacing={0.5} sx={{ mt: 1, alignItems: 'center' }}>
          <Mono
            sx={{ fontSize: 11.5, color: 'text.disabled', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {resumeCommand(s)}
          </Mono>
          <CopyButton text={resumeCommand(s)} what={t('Command copied')} />
          <Tooltip title={t('Session id')}>
            <Chip
              size="small"
              label={shortId(s.id)}
              onClick={() => void api.copyText(s.id).then(() => notify(t('Session id copied'), 'success'))}
              sx={{ fontFamily: MONO, fontSize: 11 }}
            />
          </Tooltip>
        </Stack>
        {s.live && (
          <Alert severity="info" sx={{ mt: 1.5, py: 0 }}>
            {t('This session is open in a running {ai}; what you see may be missing the latest messages.', { ai: 'Claude Code' })}
          </Alert>
        )}
      </Box>

      <Box sx={{ flex: 1, overflow: 'auto', p: 2.5, bgcolor: 'background.default' }}>
        {error ? (
          <Alert severity="error">{error}</Alert>
        ) : transcript === null ? (
          <Stack spacing={2}>
            <Skeleton variant="rounded" height={60} sx={{ alignSelf: 'flex-end', width: '60%' }} />
            <Skeleton variant="rounded" height={120} />
            <Skeleton variant="rounded" height={60} sx={{ alignSelf: 'flex-end', width: '50%' }} />
          </Stack>
        ) : visible.length === 0 ? (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t('Nothing to show.')}
          </Typography>
        ) : (
          <Stack spacing={1.5}>
            {hidden > 0 && (
              <Button size="small" onClick={() => setShown((n) => n + PAGE)} sx={{ alignSelf: 'center' }}>
                {t('Show {n} earlier ({hidden} hidden)', { n: Math.min(PAGE, hidden), hidden })}
              </Button>
            )}
            {visible.slice(hidden).map((e, i) => (
              <EntryView key={hidden + i} e={e} />
            ))}
          </Stack>
        )}
      </Box>
    </Box>
  )
}
