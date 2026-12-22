import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  MenuItem,
  Paper,
  Select,
  Skeleton,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography
} from '@mui/material'
import { useEffect, useState, type ReactNode } from 'react'
import type { Instance, SyncPlan, SyncState } from '../../../shared/types'
import { api } from '../api'
import { cleanError, commandLine } from '../format'
import { rich, t, tn } from '../i18n'
import { useStore } from '../store'
import { ChoiceDialog, EquivalentCommand, Mono } from './common'

const COLORS: Record<SyncState, 'warning' | 'info' | 'default' | 'success'> = {
  different: 'warning',
  missing: 'info',
  extra: 'default',
  same: 'success'
}

function stateLabel(state: SyncState, from: string, to: string): string {
  switch (state) {
    case 'different':
      return t('Different')
    case 'missing':
      return t('Only in {name}', { name: from })
    case 'extra':
      return t('Only in {name}', { name: to })
    case 'same':
      return t('Same')
  }
}

/** Compares this instance with another, and copies parts of the setup between them. */
export function CompareTab({ instance }: { instance: Instance }): ReactNode {
  const { active, syncCopy } = useStore()
  const name = instance.name
  const others = active.filter((i) => i.name !== name)
  const [picked, setPicked] = useState(others.find((o) => o.main)?.name ?? others[0]?.name ?? '')
  const other = others.find((o) => o.name === picked) ?? others[0]
  const [direction, setDirection] = useState<'into' | 'from'>(instance.main ? 'from' : 'into')
  // Copying never goes into main.
  const dir = instance.main ? 'from' : other?.main ? 'into' : direction
  const from = dir === 'into' ? (other?.name ?? '') : name
  const to = dir === 'into' ? name : (other?.name ?? '')

  const [plan, setPlan] = useState<SyncPlan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (!from || !to) return
    let alive = true
    void api.syncPlan(from, to).then(
      (p) => {
        if (!alive) return
        setPlan(p)
        setError(null)
        setSelected([])
      },
      (err: unknown) => alive && setError(cleanError(err))
    )
    return () => {
      alive = false
    }
  }, [from, to, reload])

  if (!other) {
    return (
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('There is no other {ai} instance to compare with.', { ai: 'Claude Code' })}
      </Typography>
    )
  }

  const current = plan && plan.from === from && plan.to === to ? plan : null
  const copyable = current?.items.filter((i) => i.state === 'different' || i.state === 'missing').map((i) => i.path) ?? []
  const toggle = (path: string): void => setSelected(selected.includes(path) ? selected.filter((p) => p !== path) : [...selected, path])
  const command = commandLine(['sync', from, to, ...selected])

  return (
    <Stack spacing={2}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {rich('Compares what copying a setup copies ({items}), each skill, agent or command on its own. Logins, history and sessions are never copied.', {
          items: t('CLAUDE.md, settings.json, keybindings.json, skills, agents and commands')
        })}
      </Typography>

      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        <Typography variant="body2">{t('Compare with')}</Typography>
        <Select size="small" value={other.name} onChange={(e) => setPicked(e.target.value)} sx={{ minWidth: 200 }} inputProps={{ 'aria-label': t('Compare with') }}>
          {others.map((o) => (
            <MenuItem key={o.name} value={o.name}>
              {o.name}
            </MenuItem>
          ))}
        </Select>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={dir}
          onChange={(_e, v: 'into' | 'from' | null) => v && setDirection(v)}
          aria-label={t('Copy direction')}
        >
          <ToggleButton value="into" disabled={instance.main}>
            {other.name} <ArrowForwardRounded fontSize="small" sx={{ mx: 0.5 }} /> {name}
          </ToggleButton>
          <ToggleButton value="from" disabled={other.main}>
            {name} <ArrowForwardRounded fontSize="small" sx={{ mx: 0.5 }} /> {other.name}
          </ToggleButton>
        </ToggleButtonGroup>
      </Stack>

      {error && <Alert severity="error">{error}</Alert>}

      {!current && !error ? (
        <Skeleton variant="rounded" height={160} />
      ) : current && current.items.length === 0 ? (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {t('Neither has any of these yet.')}
        </Typography>
      ) : (
        current && (
          <Paper sx={{ border: 1, borderColor: 'divider' }}>
            <Stack direction="row" sx={{ alignItems: 'center', px: 1, py: 0.5, borderBottom: 1, borderColor: 'divider' }}>
              <Checkbox
                size="small"
                disabled={copyable.length === 0}
                checked={copyable.length > 0 && selected.length === copyable.length}
                indeterminate={selected.length > 0 && selected.length < copyable.length}
                onChange={(e) => setSelected(e.target.checked ? copyable : [])}
                slotProps={{ input: { 'aria-label': t('Select all') } }}
              />
              <Typography variant="caption" sx={{ color: 'text.secondary', flex: 1 }}>
                {copyable.length === 0 ? t('Nothing to copy: {name} has the same already.', { name: to }) : tn(copyable.length, '{n} item can be copied', '{n} items can be copied')}
              </Typography>
            </Stack>
            {current.items.map((item) => {
              const can = item.state === 'different' || item.state === 'missing'
              return (
                <Stack
                  key={item.path}
                  direction="row"
                  spacing={1}
                  sx={{ alignItems: 'center', px: 1, py: 0.25, borderBottom: 1, borderColor: 'divider', '&:last-of-type': { borderBottom: 0 } }}
                >
                  <Checkbox
                    size="small"
                    disabled={!can}
                    checked={selected.includes(item.path)}
                    onChange={() => toggle(item.path)}
                    slotProps={{ input: { 'aria-label': item.path } }}
                  />
                  <Mono sx={{ flex: 1, minWidth: 0, fontSize: 13, color: can ? 'text.primary' : 'text.secondary' }}>{item.path}</Mono>
                  <Chip size="small" variant="outlined" color={COLORS[item.state]} label={stateLabel(item.state, from, to)} />
                </Stack>
              )
            })}
          </Paper>
        )
      )}

      <Box>
        <Button variant="contained" disabled={selected.length === 0 || busy} onClick={() => setConfirm(true)}>
          {tn(selected.length, 'Copy {n} item to {name}', 'Copy {n} items to {name}', { name: to })}
        </Button>
      </Box>

      {confirm && (
        <ChoiceDialog
          title={t('Copy to {name}?', { name: to })}
          onClose={() => setConfirm(false)}
          choices={[
            {
              label: t('Copy'),
              main: true,
              onClick: () => {
                setConfirm(false)
                setBusy(true)
                void syncCopy(from, to, selected).finally(() => {
                  setBusy(false)
                  setReload((n) => n + 1)
                })
              }
            }
          ]}
        >
          <Typography variant="body2">
            {t('These replace what {name} has. It keeps its own login, history, name badge and shared instructions.', { name: to })}
          </Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {selected.map((p) => (
              <li key={p}>
                <Mono>{p}</Mono>
              </li>
            ))}
          </Box>
          <EquivalentCommand command={command} />
        </ChoiceDialog>
      )}
    </Stack>
  )
}
