import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded'
import { Avatar, Box, IconButton, Stack, Tooltip, Typography, type SxProps, type Theme } from '@mui/material'
import { alpha, useTheme } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { nameHue } from '../format'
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

export function StatusDot({ running, size = 8 }: { running: boolean; size?: number }): ReactNode {
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-block',
        width: size,
        height: size,
        borderRadius: '50%',
        flexShrink: 0,
        bgcolor: running ? 'success.main' : 'text.disabled',
        boxShadow: running ? (t) => `0 0 0 3px ${alpha(t.palette.success.main, 0.2)}` : 'none'
      }}
    />
  )
}

export function StatusLabel({ pids, removed }: { pids: number[] | undefined; removed?: boolean }): ReactNode {
  const running = !!pids && pids.length > 0
  const label = removed ? 'Removed' : running ? (pids.length > 1 ? `Running (${pids.length})` : 'Running') : 'Idle'
  return (
    <Tooltip title={running ? `Claude Code process${pids.length > 1 ? 'es' : ''}: ${pids.join(', ')}` : ''}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', whiteSpace: 'nowrap' }}>
        <StatusDot running={running} />
        <Typography variant="body2" sx={{ color: running ? 'success.main' : 'text.secondary', fontWeight: running ? 600 : 400 }}>
          {label}
        </Typography>
      </Stack>
    </Tooltip>
  )
}

export function Mono({ children, sx }: { children: ReactNode; sx?: SxProps<Theme> }): ReactNode {
  return (
    <Box component="span" sx={{ fontFamily: MONO, fontSize: '0.92em', ...sx }}>
      {children}
    </Box>
  )
}

export function CopyButton({ text, what, size = 'small' }: { text: string; what?: string; size?: 'small' | 'medium' }): ReactNode {
  const { copy } = useStore()
  return (
    <Tooltip title="Copy">
      <IconButton size={size} onClick={() => copy(text, what)} aria-label="Copy">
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
        <CopyButton text={command} what="Command copied" />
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
  return <CommandBox command={command} label="Equivalent command" />
}

/** Removes Electron's "Error invoking remote method" prefix from IPC errors. */
export function cleanError(err: unknown): string {
  return String((err as Error)?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}
