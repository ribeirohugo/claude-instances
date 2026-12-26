import ArrowBackRounded from '@mui/icons-material/ArrowBackRounded'
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded'
import {
  Avatar,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  Skeleton,
  Stack,
  Tooltip,
  Typography,
  type SxProps,
  type Theme
} from '@mui/material'
import { alpha, useTheme } from '@mui/material/styles'
import type { ReactNode } from 'react'
import type { LiveSession, LoginState, LoginStatus, SessionState, PlanUsage, UsageLimit } from '../../../shared/types'
import { stateLabel, summary, waitingText } from '../activity'
import { nameHue, untilTime } from '../format'
import { dateLocale, msg, t, tm } from '../i18n'
import { paceWarning } from '../pace'
import { useStore } from '../store'
import { MONO } from '../theme'

export function Logo({ size = 24 }: { size?: number }): ReactNode {
  const theme = useTheme()
  const c = theme.palette.primary.main
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect x="10" y="2" width="20" height="20" rx="5" fill={c} opacity="0.35" />
      <rect x="6" y="6" width="20" height="20" rx="5" fill={c} opacity="0.6" />
      <rect x="2" y="10" width="20" height="20" rx="5" fill={c} />
      <path d="M8 16.5l3.5 3.5L8 23.5M13.5 23.5h4" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function InstanceAvatar({ name, removed, size = 32 }: { name: string; removed?: boolean; size?: number }): ReactNode {
  const theme = useTheme()
  const hue = nameHue(name)
  const dark = theme.palette.mode === 'dark'
  const bg = removed ? alpha(theme.palette.text.primary, 0.08) : `hsl(${hue} 60% ${dark ? 30 : 92}%)`
  const fg = removed ? theme.palette.text.secondary : `hsl(${hue} 70% ${dark ? 80 : 32}%)`
  return (
    <Avatar variant="rounded" sx={{ width: size, height: size, bgcolor: bg, color: fg, fontSize: size * 0.45, fontWeight: 700 }}>
      {name.slice(0, 1).toUpperCase()}
    </Avatar>
  )
}

export function StatusDot({ running, waiting = false, size = 8 }: { running: boolean; waiting?: boolean; size?: number }): ReactNode {
  const color = waiting ? 'warning' : 'success'
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-block',
        width: size,
        height: size,
        borderRadius: '50%',
        flexShrink: 0,
        bgcolor: running || waiting ? `${color}.main` : 'text.disabled',
        boxShadow: running || waiting ? (t) => `0 0 0 3px ${alpha(t.palette[color].main, 0.2)}` : 'none'
      }}
    />
  )
}

/** Status of an instance: from its open sessions when Claude Code tells what they do, else from its processes. */
export function StatusLabel({ pids, sessions = [], removed }: { pids: number[] | undefined; sessions?: LiveSession[]; removed?: boolean }): ReactNode {
  const doing = summary(sessions)
  const waiting = doing.state === 'waiting'
  const running = (!!pids && pids.length > 0) || doing.state === 'working'
  const count = (n: number): string => (n > 1 ? ` (${n})` : '')
  const label = removed
    ? t('Removed')
    : doing.state !== 'idle'
      ? stateLabel(doing.state) + count(doing.count)
      : running
        ? t('Running') + count(pids?.length ?? 0)
        : t('Idle')
  const hint = (
    <Box>
      {sessions.map((s) => (
        <div key={s.key}>
          <bdi>{s.title ?? t('Untitled')}</bdi>: {stateLabel(s.state)}
        </div>
      ))}
      {!!pids?.length && <div>{t('Processes: {ids}', { ids: pids.join(', ') })}</div>}
    </Box>
  )
  return (
    <Tooltip title={sessions.length > 0 || pids?.length ? hint : ''}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', whiteSpace: 'nowrap' }}>
        <StatusDot running={running} waiting={waiting} />
        <Typography
          variant="body2"
          sx={{ color: waiting ? 'warning.main' : running ? 'success.main' : 'text.secondary', fontWeight: running || waiting ? 600 : 400 }}
        >
          {label}
        </Typography>
      </Stack>
    </Tooltip>
  )
}

/** What one session is doing; its hint says what it waits for. */
export function SessionChip({ state, waitingFor, idle }: { state: SessionState; waitingFor: string | null; idle?: string }): ReactNode {
  return (
    <Tooltip title={state === 'waiting' ? waitingText(waitingFor) : ''}>
      <Chip
        size="small"
        variant="outlined"
        color={state === 'waiting' ? 'warning' : state === 'working' || idle ? 'success' : 'default'}
        label={state === 'idle' && idle ? idle : stateLabel(state)}
        sx={{ height: 20 }}
      />
    </Tooltip>
  )
}

/** An arrow back, which is to the right in languages written from right to left. */
export function BackIcon({ fontSize }: { fontSize?: 'small' }): ReactNode {
  const { direction } = useTheme()
  return <ArrowBackRounded fontSize={fontSize} sx={direction === 'rtl' ? { transform: 'scaleX(-1)' } : undefined} />
}

export function Mono({ children, sx }: { children: ReactNode; sx?: SxProps<Theme> }): ReactNode {
  return (
    <Box component="span" dir="ltr" sx={{ fontFamily: MONO, fontSize: '0.92em', ...sx }}>
      {children}
    </Box>
  )
}

export function CopyButton({ text, what, size = 'small' }: { text: string; what?: string; size?: 'small' | 'medium' }): ReactNode {
  const { copy } = useStore()
  return (
    <Tooltip title={t('Copy')}>
      <IconButton size={size} onClick={() => copy(text, what)} aria-label={t('Copy')}>
        <ContentCopyRounded fontSize="inherit" />
      </IconButton>
    </Tooltip>
  )
}

/** A command in a code box with a copy button. */
export function CommandBox({ command, label, prompt = '$' }: { command: string; label?: string; prompt?: string }): ReactNode {
  return (
    <Box>
      {label && (
        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
          {label}
        </Typography>
      )}
      <Stack
        direction="row"
        dir="ltr"
        sx={{
          alignItems: 'center',
          bgcolor: 'shell.code',
          border: 1,
          borderColor: 'divider',
          borderRadius: 1,
          pl: 1.5,
          pr: 0.5,
          py: 0.5,
          minHeight: 36
        }}
      >
        <Box sx={{ flex: 1, minWidth: 0, fontFamily: MONO, fontSize: 12.5, overflowX: 'auto', whiteSpace: 'pre' }}>
          {prompt && (
            <Box component="span" sx={{ color: 'text.disabled', userSelect: 'none' }}>
              {prompt}{' '}
            </Box>
          )}
          {command}
        </Box>
        <CopyButton text={command} what={t('Command copied')} />
      </Stack>
    </Box>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }): ReactNode {
  return (
    <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start', mb: 2.5 }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="h5">{title}</Typography>
        {subtitle && (
          <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
            {subtitle}
          </Typography>
        )}
      </Box>
      {actions && (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexShrink: 0 }}>
          {actions}
        </Stack>
      )}
    </Stack>
  )
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }): ReactNode {
  return (
    <Stack spacing={1.5} sx={{ alignItems: 'center', textAlign: 'center', py: 8, px: 3 }}>
      <Box
        sx={{
          width: 64,
          height: 64,
          borderRadius: 3,
          display: 'grid',
          placeItems: 'center',
          bgcolor: (t) => alpha(t.palette.primary.main, 0.1),
          color: 'primary.main',
          '& svg': { fontSize: 32 }
        }}
      >
        {icon}
      </Box>
      <Typography variant="h6">{title}</Typography>
      {children && (
        <Typography variant="body2" sx={{ color: 'text.secondary', maxWidth: 460 }}>
          {children}
        </Typography>
      )}
      {action && <Box sx={{ pt: 1 }}>{action}</Box>}
    </Stack>
  )
}

/** Shows the equivalent CLI command under a dialog's form. */
export function EquivalentCommand({ command }: { command: string }): ReactNode {
  return <CommandBox command={command} label={t('Equivalent command')} />
}

export { cleanError } from '../format'

// ---- login and usage -------------------------------------------------------------

const LOGIN_TEXT: Record<LoginState, string> = {
  'logged-in': msg('Logged in'),
  'logged-out': msg('Not logged in'),
  expired: msg('Login expired'),
  rejected: msg('Login rejected'),
  unknown: msg('Login unknown')
}

const LOGIN_HINT: Record<LoginState, string> = {
  'logged-in': '',
  'logged-out': msg('Start the instance and log in.'),
  expired: msg('Start the instance and log in again.'),
  rejected: msg('The server no longer accepts this login. Start the instance and log in again.'),
  unknown: ''
}

/** Colour for a login state; null for the normal case. */
export function loginColor(state: LoginState): string | null {
  if (state === 'rejected') return 'error.main'
  if (state === 'expired' || state === 'unknown') return 'warning.main'
  return null
}

/** "Login expired" style text with an explanation on hover. */
export function LoginLabel({ status, variant = 'body2' }: { status: LoginStatus; variant?: 'body2' | 'caption' }): ReactNode {
  const ok = status.state === 'logged-in'
  const color = loginColor(status.state) ?? (ok ? 'success.main' : 'text.disabled')
  return (
    <Tooltip title={status.error ? tm(status.error) : t(LOGIN_HINT[status.state])}>
      <Stack direction="row" spacing={0.75} component="span" sx={{ alignItems: 'center', display: 'inline-flex', whiteSpace: 'nowrap' }}>
        <Box component="span" sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: color, flexShrink: 0 }} />
        <Typography component="span" variant={variant} sx={{ color: ok ? 'text.primary' : color, fontWeight: ok ? 400 : 600 }}>
          {t(LOGIN_TEXT[status.state])}
        </Typography>
      </Stack>
    </Tooltip>
  )
}

function usageColor(limit: UsageLimit): 'primary' | 'warning' | 'error' {
  const sev = (limit.severity ?? '').toLowerCase()
  if (limit.percent >= 90 || /critical|exceeded|blocked/.test(sev)) return 'error'
  if (limit.percent >= 70 || /warn|high/.test(sev)) return 'warning'
  return 'primary'
}

const SHORT_LABELS: Record<string, string> = {
  session: msg('Session'),
  five_hour: msg('Session'),
  weekly_all: msg('Week'),
  seven_day: msg('Week'),
  weekly_opus: 'Opus',
  seven_day_opus: 'Opus',
  weekly_sonnet: 'Sonnet',
  seven_day_sonnet: 'Sonnet'
}

function resetText(limit: UsageLimit): string {
  if (!limit.resetsAt) return ''
  const at = new Date(limit.resetsAt)
  const sameDay = at.toDateString() === new Date().toDateString()
  const when = sameDay
    ? at.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
    : at.toLocaleString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  return t('Resets {when} ({time})', { when: untilTime(limit.resetsAt), time: when })
}

function pct(n: number): string {
  return `${Math.round(n)}%`
}

/** A usage limit with its bar, percentage and reset time (instance page). */
export function UsageMeter({ limit, usage }: { limit: UsageLimit; usage: PlanUsage }): ReactNode {
  const pace = paceWarning(limit, usage)
  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: 'baseline', mb: 0.5 }}>
        <Typography variant="body2" sx={{ flex: 1, fontWeight: 600 }}>
          {tm(limit.label)}
        </Typography>
        <Typography variant="body2" sx={{ fontWeight: 600, color: `${usageColor(limit)}.main` }}>
          {t('{percent} used', { percent: pct(limit.percent) })}
        </Typography>
      </Stack>
      <LinearProgress
        variant="determinate"
        value={Math.min(100, Math.max(0, limit.percent))}
        color={usageColor(limit)}
        sx={{ height: 8, borderRadius: 4 }}
        aria-label={`${tm(limit.label)}: ${t('{percent} used', { percent: pct(limit.percent) })}`}
      />
      {limit.resetsAt && (
        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.5 }}>
          {resetText(limit)}
        </Typography>
      )}
      {pace && (
        <Typography variant="body2" sx={{ mt: 0.5 }}>
          {pace}
        </Typography>
      )}
    </Box>
  )
}

/** Compact usage for the instances table: up to two small bars. */
export function UsageMini({ login, usage }: { login: LoginStatus | undefined; usage: PlanUsage | undefined }): ReactNode {
  const dash = (hint: string): ReactNode => (
    <Tooltip title={hint}>
      <Typography variant="body2" component="span" sx={{ color: 'text.disabled' }}>
        —
      </Typography>
    </Tooltip>
  )
  if (!login) return <Skeleton width={110} />
  if (login.state !== 'logged-in') return dash(login.state === 'rejected' ? t('The server rejected this login') : t('Not logged in'))
  if (!usage) return <Skeleton width={110} />
  if (usage.error || usage.limits.length === 0) return dash(usage.error ? tm(usage.error) : t('No usage limits reported'))
  const shown = usage.limits.slice(0, 2)
  return (
    <Tooltip
      title={
        <Box>
          {usage.limits.map((l) => (
            <div key={l.kind}>
              {tm(l.label)}: {t('{percent} used', { percent: pct(l.percent) })}{l.resetsAt ? ` · ${t('resets {when}', { when: untilTime(l.resetsAt) })}` : ''}
              <div>{paceWarning(l, usage)}</div>
            </div>
          ))}
        </Box>
      }
    >
      <Stack spacing={0.5} sx={{ minWidth: 130 }}>
        {shown.map((l) => (
          <Stack key={l.kind} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Typography variant="caption" sx={{ width: 48, color: 'text.secondary', flexShrink: 0 }}>
              {SHORT_LABELS[l.kind] ? t(SHORT_LABELS[l.kind]) : tm(l.label)}
            </Typography>
            <LinearProgress
              variant="determinate"
              value={Math.min(100, Math.max(0, l.percent))}
              color={usageColor(l)}
              sx={{ flex: 1, height: 5, borderRadius: 3, minWidth: 40 }}
            />
            <Typography variant="caption" sx={{ width: 32, textAlign: 'right', fontWeight: 600, color: `${usageColor(l)}.main` }}>
              {pct(l.percent)}
            </Typography>
          </Stack>
        ))}
      </Stack>
    </Tooltip>
  )
}

export interface Choice {
  label: string
  onClick: () => void
  /** The main choice is filled; a dangerous one is red. */
  main?: boolean
  danger?: boolean
}

/** A question with a few answers. Closing it, or Cancel, is always one of them. */
export function ChoiceDialog({ title, children, choices, onClose }: { title: string; children: ReactNode; choices: Choice[]; onClose: () => void }): ReactNode {
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ fontWeight: 600 }}>{title}</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5}>{children}</Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={onClose}>{t('Cancel')}</Button>
        {choices.map((c) => (
          <Button key={c.label} variant={c.main ? 'contained' : 'text'} color={c.danger ? 'error' : 'primary'} onClick={c.onClick}>
            {c.label}
          </Button>
        ))}
      </DialogActions>
    </Dialog>
  )
}
