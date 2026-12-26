import AddRounded from '@mui/icons-material/AddRounded'
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded'
import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined'
import LayersOutlined from '@mui/icons-material/LayersOutlined'
import LockOutlined from '@mui/icons-material/LockOutlined'
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded'
import RefreshRounded from '@mui/icons-material/RefreshRounded'
import SearchOffRounded from '@mui/icons-material/SearchOffRounded'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  IconButton,
  Link,
  Paper,
  Skeleton,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  Tooltip,
  Typography
} from '@mui/material'
import { alpha } from '@mui/material/styles'
import { useMemo, useState, type ReactNode } from 'react'
import type { Instance, LoginStatus } from '../../../shared/types'
import { api, isWindows, REPO_URL } from '../api'
import { absoluteTime, formatSize, planLabel, relativeTime, tildePath } from '../format'
import { msg, rich, t, tm } from '../i18n'
import { useStore } from '../store'
import { cleanError, CommandBox, EmptyState, InstanceAvatar, LoginLabel, Mono, PageHeader, StatusLabel, UsageMini } from './common'
import { InstanceMenu } from './InstanceMenu'

type SortKey = 'name' | 'status' | 'account' | 'usage' | 'lastUsed' | 'size'

export function matches(i: Instance, q: string): boolean {
  if (!q) return true
  const s = q.toLowerCase()
  return [i.name, i.command, i.account, i.org, i.config].some((v) => v?.toLowerCase().includes(s))
}

function StatCard({ label, value, hint }: { label: string; value: ReactNode; hint?: string }): ReactNode {
  return (
    <Paper sx={{ flex: '1 1 120px', p: 2, border: 1, borderColor: 'divider', minWidth: 0 }}>
      <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600 }}>
        {label}
      </Typography>
      <Typography sx={{ fontSize: 24, fontWeight: 700, lineHeight: 1.3, mt: 0.25 }}>{value}</Typography>
      {hint && (
        <Typography variant="caption" sx={{ color: 'text.disabled' }} noWrap component="div">
          {hint}
        </Typography>
      )}
    </Paper>
  )
}

/** Account, plan and organization; or what is wrong with the login. */
function AccountCell({ instance, login }: { instance: Instance; login: LoginStatus | undefined }): ReactNode {
  const email = login?.email ?? instance.account
  const loggedOut = login ? login.state === 'logged-out' : !instance.account
  if (loggedOut || !email) {
    return login && login.state !== 'logged-out' ? (
      <LoginLabel status={login} />
    ) : (
      <Typography variant="body2" sx={{ color: 'text.disabled', fontStyle: 'italic' }}>
        {t('Not logged in')}
      </Typography>
    )
  }
  const details = [planLabel(login?.plan ?? null), login?.org ?? instance.org].filter(Boolean).join(' · ')
  return (
    <>
      <Typography variant="body2" noWrap>
        {email}
      </Typography>
      {login && login.state !== 'logged-in' ? (
        <LoginLabel status={login} variant="caption" />
      ) : (
        details && (
          <Typography variant="caption" sx={{ color: 'text.secondary' }} noWrap component="div">
            <bdi>{details}</bdi>
          </Typography>
        )
      )}
    </>
  )
}

export function CliMissing(): ReactNode {
  const { system, navigate } = useStore()
  if (!system || (system.cli.found && system.cli.version)) return null
  return (
    <Alert
      severity="error"
      sx={{ mb: 2 }}
      action={
        <Button color="inherit" size="small" onClick={() => navigate({ page: 'settings' })}>
          {t('Settings')}
        </Button>
      }
    >
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        {system.cli.error ? tm(system.cli.error) : t('claude-instances was not found')}
      </Typography>
      <Typography variant="body2" sx={{ mb: 1 }}>
        {t('Install the command line tool, then reopen the app (or set its path in Settings):')}
      </Typography>
      <CommandBox
        prompt={isWindows ? 'PS>' : '$'}
        command={
          isWindows
            ? 'irm https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.ps1 | iex'
            : 'curl -fsSL https://raw.githubusercontent.com/ribeirohugo/claude-instances/main/install.sh | sh'
        }
      />
    </Alert>
  )
}

const INSTALL_DISMISSED_KEY = 'cliInstallDismissed'

/**
 * Offers to install the claude-instances command with the copy bundled with
 * the app, when it is not installed yet or older. Instance commands
 * (claude-<name>) work without it; it is for using claude-instances itself
 * in a terminal.
 */
export function CliInstallBanner(): ReactNode {
  const { system, installCli } = useStore()
  const [busy, setBusy] = useState(false)
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(INSTALL_DISMISSED_KEY) === '1')
  const action = system?.cli.installAction
  // A missing command can be dismissed; an outdated one is shown until updated.
  if (!system || !action || (action === 'install' && dismissed)) return null
  return (
    <Alert
      severity={action === 'update' ? 'warning' : 'info'}
      sx={{ mb: 2 }}
      onClose={
        action === 'install'
          ? () => {
              localStorage.setItem(INSTALL_DISMISSED_KEY, '1')
              setDismissed(true)
            }
          : undefined
      }
      action={
        <Button
          color="inherit"
          size="small"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await installCli()
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? t('Installing…') : action === 'update' ? t('Update') : t('Install')}
        </Button>
      }
    >
      {action === 'update'
        ? rich("Your {command} command is older than this app's. Update it to use the same version in your terminal.", {
            command: <Mono>{['claude-instances', system.cli.installed?.version].filter(Boolean).join(' ')}</Mono>
          })
        : rich('The {command} command is not installed. Install it to manage instances from your terminal too.', {
            command: <Mono>claude-instances</Mono>
          })}
    </Alert>
  )
}


/** Marks the original Claude Code on its details page. */
export function MainChip(): ReactNode {
  return (
    <Tooltip title={mainHint()}>
      <Chip size="small" icon={<LockOutlined />} label={t('Original {command}', { command: 'claude' })} variant="outlined" />
    </Tooltip>
  )
}

function mainHint(): string {
  return t('Your original {ai} ({command}, {folder}). claude-instances never renames or removes it.', { ai: 'Claude Code', command: 'claude', folder: '~/.claude' })
}

function whatIsAnInstance(yours: 'original' | 'main'): ReactNode {
  return rich(
    yours === 'original'
      ? msg('An instance is a separate Claude Code with its own command, e.g. {first} and {second}, so you can use two accounts side by side. Your original {command} stays untouched.')
      : msg('An instance is a separate Claude Code with its own command, e.g. {first} and {second}, so you can use two accounts side by side. Your main {command} stays untouched.'),
    { first: <Mono>claude-work</Mono>, second: <Mono>claude-personal</Mono>, command: <Mono>claude</Mono> }
  )
}

export function InstancesPage(): ReactNode {
  const { instances, active, managed, running, activity, login, usage, query, setQuery, refresh, refreshing, loadError, openDialog, navigate, start, notify, system } =
    useStore()
  const [selected, setSelected] = useState<string[]>([])
  const [onlyRunning, setOnlyRunning] = useState(false)
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'name', dir: 'asc' })

  const isRunning = (n: string): boolean => (running[n]?.length ?? 0) > 0

  const rows = useMemo(() => {
    const list = active.filter((i) => matches(i, query) && (!onlyRunning || (running[i.name]?.length ?? 0) > 0))
    const val = (i: Instance): string | number => {
      switch (sort.key) {
        case 'status':
          return running[i.name]?.length ?? 0
        case 'account':
          return login[i.name]?.email ?? i.account ?? '~'
        case 'usage':
          return usage[i.name]?.limits[0]?.percent ?? -1
        case 'lastUsed':
          return i.lastUsed ? new Date(i.lastUsed).getTime() : 0
        case 'size':
          return i.sizeBytes
        default:
          return i.name
      }
    }
    return list.sort((a, b) => {
      // The main Claude Code always comes first.
      if (a.main !== b.main) return a.main ? -1 : 1
      const va = val(a)
      const vb = val(b)
      const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb))
      return sort.dir === 'asc' ? c : -c
    })
  }, [active, query, onlyRunning, running, sort, login, usage])

  // Only managed instances can be selected (to delete them); main cannot.
  const selectable = rows.filter((r) => !r.main)
  const visibleSelected = selected.filter((n) => selectable.some((r) => r.name === n))
  const allChecked = selectable.length > 0 && visibleSelected.length === selectable.length
  const runningCount = active.filter((i) => isRunning(i.name)).length
  const loggedIn = active.filter((i) => (login[i.name] ? login[i.name].state === 'logged-in' : !!i.account)).length
  const totalSize = active.reduce((n, i) => n + i.sizeBytes, 0)
  const loading = instances === null

  const toggle = (name: string): void =>
    setSelected((s) => (s.includes(name) ? s.filter((n) => n !== name) : [...s, name]))

  const sortHeader = (key: SortKey, label: string): ReactNode => (
    <TableSortLabel
      active={sort.key === key}
      direction={sort.key === key ? sort.dir : 'asc'}
      onClick={() => setSort((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }))}
    >
      {label}
    </TableSortLabel>
  )

  return (
    <Box sx={{ p: 3, maxWidth: 1400 }}>
      <PageHeader
        title={t('Instances')}
        subtitle={
          <>
            {t('Independent Claude Code instances, each with its own login, settings, MCP servers and history.')}{' '}
            <Link component="button" variant="body2" onClick={() => void api.openExternal(`${REPO_URL}#readme`)} sx={{ verticalAlign: 'baseline' }}>
              {t('Learn more')}
            </Link>
          </>
        }
      />

      <CliMissing />
      <CliInstallBanner />
      {loadError && (
        <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" size="small" onClick={() => void refresh()}>{t('Retry')}</Button>}>
          {t('Could not list instances: {reason}', { reason: loadError })}
        </Alert>
      )}

      <Stack direction="row" spacing={2} useFlexGap sx={{ flexWrap: 'wrap', mb: 2.5 }}>
        <StatCard
          label={t('Instances')}
          value={loading ? <Skeleton width={40} /> : managed.length}
          hint={t('Launchers in {folder}', { folder: tildePath(system?.binDir ?? '', system?.home) })}
        />
        <StatCard label={t('Running')} value={loading ? <Skeleton width={40} /> : runningCount} hint={t('Detected Claude Code processes')} />
        <StatCard label={t('Logged in')} value={loading ? <Skeleton width={40} /> : `${loggedIn} / ${active.length}`} hint={t('Checked with {command}', { command: 'claude auth status' })} />
        <StatCard label={t('Disk usage')} value={loading ? <Skeleton width={80} /> : formatSize(totalSize)} hint={t('Total of all config folders')} />
      </Stack>

      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 1.5 }}>
        <FormControlLabel
          control={<Switch size="small" checked={onlyRunning} onChange={(e) => setOnlyRunning(e.target.checked)} />}
          label={<Typography variant="body2">{t('Only show running')}</Typography>}
          sx={{ ml: 0 }}
        />
        {query && (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t('Filtered by “{text}”', { text: query })} ·{' '}
            <Link component="button" variant="body2" onClick={() => setQuery('')}>
              {t('clear')}
            </Link>
          </Typography>
        )}
        <Box sx={{ flex: 1 }} />
        {visibleSelected.length > 0 && (
          <Button
            color="error"
            variant="outlined"
            startIcon={<DeleteOutlineRounded />}
            onClick={() => openDialog({ kind: 'delete', names: visibleSelected })}
          >
            {t('Delete selected ({n})', { n: visibleSelected.length })}
          </Button>
        )}
        <Tooltip title={t('Refresh')}>
          <span>
            <IconButton aria-label={t('Refresh')} onClick={() => void refresh()} disabled={refreshing}>
              <RefreshRounded fontSize="small" sx={refreshing ? { animation: 'spin 1s linear infinite', '@keyframes spin': { to: { transform: 'rotate(360deg)' } } } : undefined} />
            </IconButton>
          </span>
        </Tooltip>
        <Button variant="contained" startIcon={<AddRounded />} onClick={() => openDialog({ kind: 'create' })}>
          {t('Create instance')}
        </Button>
      </Stack>

      <Paper sx={{ border: 1, borderColor: 'divider', overflow: 'hidden' }}>
        {!loading && active.length === 0 ? (
          <EmptyState
            icon={<LayersOutlined />}
            title={t('No instances yet')}
            action={
              <Button variant="contained" startIcon={<AddRounded />} onClick={() => openDialog({ kind: 'create' })}>
                {t('Create your first instance')}
              </Button>
            }
          >
            {whatIsAnInstance('original')}
          </EmptyState>
        ) : !loading && rows.length === 0 ? (
          <EmptyState icon={<SearchOffRounded />} title={t('No matching instances')}>
            {onlyRunning ? t('Nothing matches your search among running instances.') : t('Nothing matches your search.')}
          </EmptyState>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox">
                    <Checkbox
                      size="small"
                      checked={allChecked}
                      indeterminate={visibleSelected.length > 0 && !allChecked}
                      onChange={() => setSelected(allChecked ? [] : selectable.map((r) => r.name))}
                      disabled={loading || selectable.length === 0}
                    />
                  </TableCell>
                  <TableCell>{sortHeader('name', t('Name'))}</TableCell>
                  <TableCell>{sortHeader('status', t('Status'))}</TableCell>
                  <TableCell>{sortHeader('account', t('Account'))}</TableCell>
                  <TableCell>
                    <Tooltip title={t('Plan usage, as /usage shows it. Checking it does not use tokens.')}>
                      <span>{sortHeader('usage', t('Usage'))}</span>
                    </Tooltip>
                  </TableCell>
                  <TableCell>{sortHeader('lastUsed', t('Last used'))}</TableCell>
                  <TableCell align="right">{sortHeader('size', t('Size'))}</TableCell>
                  <TableCell align="right">{t('Actions')}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {loading
                  ? [0, 1, 2].map((k) => (
                      <TableRow key={k}>
                        <TableCell padding="checkbox" />
                        <TableCell>
                          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                            <Skeleton variant="rounded" width={32} height={32} />
                            <Box>
                              <Skeleton width={90} />
                              <Skeleton width={120} height={14} />
                            </Box>
                          </Stack>
                        </TableCell>
                        {[60, 160, 120, 90, 50, 100].map((w, j) => (
                          <TableCell key={j}>
                            <Skeleton width={w} />
                          </TableCell>
                        ))}
                      </TableRow>
                    ))
                  : rows.map((i) => {
                      const pids = running[i.name]
                      return (
                        <TableRow
                          key={i.name}
                          hover
                          selected={selected.includes(i.name)}
                          onClick={() => navigate({ page: 'instance', name: i.name })}
                          sx={{
                            cursor: 'pointer',
                            '& .row-actions': { opacity: 0.55 },
                            '&:hover .row-actions': { opacity: 1 },
                            '&.Mui-selected': { bgcolor: (t) => alpha(t.palette.primary.main, 0.08) }
                          }}
                        >
                          <TableCell padding="checkbox" onClick={(e) => e.stopPropagation()}>
                            {i.main ? (
                              <Tooltip title={mainHint()}>
                                <LockOutlined fontSize="small" sx={{ display: 'block', mx: 'auto', color: 'text.disabled' }} />
                              </Tooltip>
                            ) : (
                              <Checkbox size="small" checked={selected.includes(i.name)} onChange={() => toggle(i.name)} />
                            )}
                          </TableCell>
                          <TableCell>
                            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                              <InstanceAvatar name={i.name} />
                              <Box sx={{ minWidth: 0 }}>
                                <Typography variant="body2" sx={{ fontWeight: 600, color: 'primary.main' }}>
                                  {i.name}
                                </Typography>
                                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                                  <Mono>{i.command}</Mono>
                                </Typography>
                              </Box>
                            </Stack>
                          </TableCell>
                          <TableCell>
                            <StatusLabel pids={pids} sessions={activity[i.name]} />
                          </TableCell>
                          <TableCell sx={{ maxWidth: 280 }}>
                            <AccountCell instance={i} login={login[i.name]} />
                          </TableCell>
                          <TableCell sx={{ width: 190 }}>
                            <UsageMini login={login[i.name]} usage={usage[i.name]} />
                          </TableCell>
                          <TableCell>
                            <Tooltip title={absoluteTime(i.lastUsed)}>
                              <Typography variant="body2" sx={{ color: i.lastUsed ? 'text.primary' : 'text.disabled', whiteSpace: 'nowrap' }}>
                                {relativeTime(i.lastUsed)}
                              </Typography>
                            </Tooltip>
                          </TableCell>
                          <TableCell align="right">
                            <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>
                              {formatSize(i.sizeBytes)}
                            </Typography>
                          </TableCell>
                          <TableCell align="right" onClick={(e) => e.stopPropagation()} sx={{ whiteSpace: 'nowrap' }}>
                            <Stack direction="row" spacing={0.25} className="row-actions" sx={{ justifyContent: 'flex-end', transition: 'opacity .15s' }}>
                              <Tooltip title={t('Open in terminal')}>
                                <IconButton size="small" color="primary" onClick={() => void start(i.name)} aria-label={t('Open {name} in a terminal', { name: i.name })}>
                                  <PlayArrowRounded fontSize="small" />
                                </IconButton>
                              </Tooltip>
                              <Tooltip title={t('Open config folder')}>
                                <IconButton size="small" onClick={() => void api.openPath(i.config).catch((e) => notify(cleanError(e), 'error'))}>
                                  <FolderOpenOutlined fontSize="small" />
                                </IconButton>
                              </Tooltip>
                              <Tooltip title={i.main ? t('claude-instances never removes your main Claude Code') : t('Delete')}>
                                <span>
                                  <IconButton size="small" disabled={i.main} onClick={() => openDialog({ kind: 'delete', names: [i.name] })}>
                                    <DeleteOutlineRounded fontSize="small" />
                                  </IconButton>
                                </span>
                              </Tooltip>
                              <InstanceMenu instance={i} running={(pids?.length ?? 0) > 0} />
                            </Stack>
                          </TableCell>
                        </TableRow>
                      )
                    })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Paper>

      {!loading && active.length > 0 && managed.length === 0 && !query && !onlyRunning && (
        <Alert
          severity="info"
          sx={{ mt: 2 }}
          action={
            <Button color="inherit" size="small" startIcon={<AddRounded />} onClick={() => openDialog({ kind: 'create' })}>
              {t('Create')}
            </Button>
          }
        >
          {t('No instances yet.')} {whatIsAnInstance('main')}
        </Alert>
      )}

      {!loading && active.length > 0 && (
        <Typography variant="caption" sx={{ display: 'block', color: 'text.disabled', mt: 1.5 }}>
          {rich('Showing {shown} of {total} instances, including your main {command}.', { shown: rows.length, total: active.length, command: <Mono>claude</Mono> })}{' '}
          {t("Running status is detected from Claude Code processes: those not started with an instance's command count as main.")}
        </Typography>
      )}
    </Box>
  )
}
