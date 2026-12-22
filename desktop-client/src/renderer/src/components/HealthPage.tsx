import CheckCircleOutlineRounded from '@mui/icons-material/CheckCircleOutlineRounded'
import ErrorOutlineRounded from '@mui/icons-material/ErrorOutlineRounded'
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded'
import InfoOutlined from '@mui/icons-material/InfoOutlined'
import RefreshRounded from '@mui/icons-material/RefreshRounded'
import WarningAmberRounded from '@mui/icons-material/WarningAmberRounded'
import { Alert, Box, Button, CircularProgress, Collapse, Link, Paper, Skeleton, Stack, Typography } from '@mui/material'
import { useState, type ReactNode } from 'react'
import { commandFor } from '../../../shared/names'
import type { CheckStatus, DoctorCheck } from '../../../shared/types'
import { api } from '../api'
import { relativeTime } from '../format'
import { t, tn } from '../i18n'
import { useStore } from '../store'
import { ChoiceDialog, EquivalentCommand, PageHeader } from './common'

/** Not about the app: they describe the shell doctor runs in, which here is the app's own. */
const HIDDEN = new Set(['shell'])

const ICONS: Record<CheckStatus, ReactNode> = {
  fail: <ErrorOutlineRounded color="error" />,
  warn: <WarningAmberRounded color="warning" />,
  info: <InfoOutlined color="info" />,
  ok: <CheckCircleOutlineRounded color="success" />
}

/** Checks of the report the app shows: problems first, as doctor orders them. */
export function shownChecks(checks: DoctorCheck[]): DoctorCheck[] {
  return checks.filter((c) => !HIDDEN.has(c.id))
}

/** How many checks want attention, for the badge in the sidebar. */
export function healthCount(checks: DoctorCheck[] | undefined): { problems: number; warnings: number } {
  const shown = shownChecks(checks ?? [])
  return { problems: shown.filter((c) => c.status === 'fail').length, warnings: shown.filter((c) => c.status === 'warn').length }
}

/** Text with its https links clickable. */
function Linked({ text }: { text: string }): ReactNode {
  const parts = text.split(/(https:\/\/\S+[^\s.,;)])/g)
  return parts.map((p, i) =>
    i % 2 === 1 ? (
      <Link key={i} component="button" onClick={() => void api.openExternal(p)} sx={{ verticalAlign: 'baseline', fontSize: 'inherit' }}>
        {p}
      </Link>
    ) : (
      <span key={i}>{p}</span>
    )
  )
}

function CheckRow({ check, onFix }: { check: DoctorCheck; onFix: (c: DoctorCheck) => void }): ReactNode {
  const { navigate } = useStore()
  const args = check.fixArgs
  let action: ReactNode = null
  if (check.id === 'path') {
    action = <Button size="small" onClick={() => navigate({ page: 'settings' })}>{t('Open settings')}</Button>
  } else if (check.id === 'removed') {
    action = <Button size="small" onClick={() => navigate({ page: 'removed' })}>{t('Review')}</Button>
  } else if (args?.[0] === 'run') {
    action = <Button size="small" variant="outlined" onClick={() => onFix(check)}>{t('Open {name}', { name: commandFor(args[1]) })}</Button>
  } else if (args) {
    action = <Button size="small" variant="outlined" onClick={() => onFix(check)}>{t('Fix')}</Button>
  }
  return (
    <Stack direction="row" spacing={1.5} sx={{ py: 1.5, borderBottom: 1, borderColor: 'divider', alignItems: 'flex-start', '&:last-of-type': { borderBottom: 0 } }}>
      <Box sx={{ pt: 0.25, display: 'flex' }}>{ICONS[check.status]}</Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 500, overflowWrap: 'anywhere' }}>
          <bdi dir="ltr">{check.title}</bdi>
        </Typography>
        {check.status !== 'ok' && check.detail && (
          <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.25 }}>
            <bdi dir="ltr">{check.detail}</bdi>
          </Typography>
        )}
        {check.status !== 'ok' && check.fix && (
          <Typography variant="caption" component="div" sx={{ color: 'text.secondary', mt: 0.5, overflowWrap: 'anywhere' }}>
            <bdi dir="ltr">
              → <Linked text={check.fix} />
            </bdi>
          </Typography>
        )}
      </Box>
      {action && <Box sx={{ flexShrink: 0 }}>{action}</Box>}
    </Stack>
  )
}

export function HealthPage(): ReactNode {
  const { health, healthError, checkingHealth, checkHealth, fixCheck } = useStore()
  const [showPassed, setShowPassed] = useState(false)
  const [confirm, setConfirm] = useState<DoctorCheck | null>(null)
  const checks = shownChecks(health?.checks ?? [])
  const attention = checks.filter((c) => c.status !== 'ok')
  const passed = checks.filter((c) => c.status === 'ok')
  const { problems, warnings } = healthCount(health?.checks)

  const onFix = (c: DoctorCheck): void => {
    // Opening an instance changes nothing: no need to ask.
    if (c.fixArgs?.[0] === 'run') void fixCheck(c)
    else setConfirm(c)
  }

  return (
    <Box sx={{ p: 3, maxWidth: 1040 }}>
      <PageHeader
        title={t('Health')}
        subtitle={t('What claude-instances doctor finds in your setup: Claude Code, PATH, launchers and accounts. Checking changes nothing.')}
        actions={
          <Button
            startIcon={checkingHealth ? <CircularProgress size={16} color="inherit" /> : <RefreshRounded />}
            disabled={checkingHealth}
            onClick={() => void checkHealth()}
          >
            {t('Check again')}
          </Button>
        }
      />

      {healthError && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {healthError}
        </Alert>
      )}

      {!health && !healthError ? (
        <Skeleton variant="rounded" height={200} />
      ) : (
        health && (
          <Stack spacing={2}>
            <Alert severity={problems > 0 ? 'error' : warnings > 0 ? 'warning' : 'success'}>
              {problems > 0
                ? tn(problems, '{n} problem stops instances from working.', '{n} problems stop instances from working.')
                : warnings > 0
                  ? tn(warnings, 'No problems, {n} warning.', 'No problems, {n} warnings.')
                  : t('Everything looks good.')}{' '}
              <Typography component="span" variant="caption" sx={{ opacity: 0.8 }}>
                {t('Checked {when}.', { when: relativeTime(new Date(health.checkedAt).toISOString(), true) })}
              </Typography>
            </Alert>

            {attention.length > 0 && (
              <Paper sx={{ border: 1, borderColor: 'divider', px: 2.5, py: 0.5 }}>
                {attention.map((c, i) => (
                  <CheckRow key={`${c.id}-${i}`} check={c} onFix={onFix} />
                ))}
              </Paper>
            )}

            {passed.length > 0 && (
              <Paper sx={{ border: 1, borderColor: 'divider', px: 2.5, py: 1 }}>
                <Button
                  onClick={() => setShowPassed(!showPassed)}
                  endIcon={<ExpandMoreRounded sx={{ transform: showPassed ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }} />}
                  sx={{ color: 'text.secondary' }}
                >
                  {tn(passed.length, '{n} check passed', '{n} checks passed')}
                </Button>
                <Collapse in={showPassed}>
                  {passed.map((c, i) => (
                    <CheckRow key={`${c.id}-${i}`} check={c} onFix={onFix} />
                  ))}
                </Collapse>
              </Paper>
            )}
          </Stack>
        )
      )}

      {confirm?.fixArgs && (
        <ChoiceDialog
          title={t('Fix this?')}
          onClose={() => setConfirm(null)}
          choices={[
            {
              label: t('Fix'),
              main: true,
              onClick: () => {
                setConfirm(null)
                void fixCheck(confirm)
              }
            }
          ]}
        >
          <Typography variant="body2">
            <bdi dir="ltr">{confirm.title}</bdi>
          </Typography>
          <EquivalentCommand command={`claude-instances ${confirm.fixArgs.join(' ')}`} />
        </ChoiceDialog>
      )}
    </Box>
  )
}
