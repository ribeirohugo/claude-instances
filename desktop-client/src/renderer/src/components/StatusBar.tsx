import TerminalRounded from '@mui/icons-material/TerminalRounded'
import { Box, ButtonBase, Stack, Tooltip, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { msg, t, tm, tn } from '../i18n'
import { useStore } from '../store'
import { StatusDot } from './common'

const SOURCE_LABEL = { installed: msg('installed'), bundled: msg('bundled with the app'), custom: msg('custom path'), none: '' }

export function StatusBar(): ReactNode {
  const { system, running, consoleOpen, setConsoleOpen, navigate, refreshing } = useStore()
  const cliOk = !!system?.cli.found && !!system.cli.version
  const runningCount = Object.values(running).filter((pids) => pids.length > 0).length

  return (
    <Stack
      direction="row"
      sx={{
        height: 30,
        flexShrink: 0,
        alignItems: 'center',
        px: 1.5,
        gap: 2,
        borderTop: 1,
        borderColor: 'divider',
        bgcolor: 'shell.header',
        fontSize: 12
      }}
    >
      <Tooltip title={system?.cli.path ?? ''}>
        <ButtonBase onClick={() => navigate({ page: 'settings' })} sx={{ borderRadius: 1, px: 0.75, py: 0.25, gap: 1 }}>
          <Box
            component="span"
            sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: !system ? 'text.disabled' : cliOk ? 'success.main' : 'error.main' }}
          />
          <Typography variant="caption" sx={{ fontWeight: 600 }}>
            {!system
              ? t('Starting…')
              : cliOk
                ? `claude-instances ${system.cli.version}`
                : system.cli.error ? tm(system.cli.error) : t('claude-instances not found')}
          </Typography>
          {cliOk && system && (
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              ({t(SOURCE_LABEL[system.cli.source])})
            </Typography>
          )}
        </ButtonBase>
      </Tooltip>

      {system && (
        <Typography variant="caption" sx={{ color: system.claude.found ? 'text.secondary' : 'warning.main' }}>
          {system.claude.found ? `Claude Code ${system.claude.version}` : t('Claude Code not found on PATH')}
        </Typography>
      )}

      {refreshing && (
        <Typography variant="caption" sx={{ color: 'text.disabled' }}>
          {t('Refreshing…')}
        </Typography>
      )}

      <Box sx={{ flex: 1 }} />

      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <StatusDot running={runningCount > 0} size={7} />
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {runningCount === 0 ? t('No instances running') : tn(runningCount, '{n} instance running', '{n} instances running')}
        </Typography>
      </Stack>

      <ButtonBase
        onClick={() => setConsoleOpen(!consoleOpen)}
        sx={{
          gap: 0.75,
          px: 1,
          height: 22,
          borderRadius: 1,
          color: consoleOpen ? 'primary.main' : 'text.secondary',
          bgcolor: consoleOpen ? (t) => alpha(t.palette.primary.main, 0.12) : 'transparent',
          '&:hover': { bgcolor: (t) => alpha(t.palette.text.primary, 0.08) }
        }}
      >
        <TerminalRounded sx={{ fontSize: 15 }} />
        <Typography variant="caption" sx={{ fontWeight: 600 }}>
          {t('Terminal')}
        </Typography>
      </ButtonBase>
    </Stack>
  )
}
