// Building blocks of the settings.

import { Box, FormControlLabel, Paper, Stack, Switch, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import type { AppSettings } from '../../../../shared/types'
import { useStore } from '../../store'

export function Card({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <Paper sx={{ border: 1, borderColor: 'divider', p: 2.5 }}>
      <Typography variant="subtitle2">{title}</Typography>
      {description && (
        <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.25, mb: 1.5 }}>
          {description}
        </Typography>
      )}
      <Box sx={{ mt: description ? 0 : 1.5 }}>{children}</Box>
    </Paper>
  )
}

export function Row({ label, value }: { label: string; value: ReactNode }): ReactNode {
  return (
    <Stack direction="row" sx={{ py: 0.75 }}>
      <Typography variant="body2" sx={{ width: 170, color: 'text.secondary', flexShrink: 0 }}>
        {label}
      </Typography>
      <Typography variant="body2" component="div" sx={{ overflowWrap: 'anywhere', minWidth: 0 }}>
        {value}
      </Typography>
    </Stack>
  )
}

type SwitchName = { [K in keyof AppSettings]: AppSettings[K] extends boolean ? K : never }[keyof AppSettings]

/** An on/off setting, with what it does under its name. */
export function SettingSwitch({ name, label, hint, disabled }: { name: SwitchName; label: string; hint?: ReactNode; disabled?: boolean }): ReactNode {
  const { settings, updateSettings } = useStore()
  return (
    <FormControlLabel
      disabled={disabled}
      sx={{ display: 'flex', alignItems: 'flex-start', py: 0.5, mr: 0 }}
      control={<Switch checked={settings[name]} onChange={(e) => void updateSettings({ [name]: e.target.checked })} />}
      label={
        <Box sx={{ pt: 1 }}>
          <Typography variant="body2">{label}</Typography>
          {hint && (
            <Typography variant="caption" component="div" sx={{ color: 'text.secondary' }}>
              {hint}
            </Typography>
          )}
        </Box>
      }
    />
  )
}
