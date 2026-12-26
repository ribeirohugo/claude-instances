import { Alert } from '@mui/material'
import type { ReactNode } from 'react'
import { isMac } from '../../api'
import { t } from '../../i18n'
import { useStore } from '../../store'
import { Card, SettingSwitch } from './parts'

export function TrayTab(): ReactNode {
  const { settings } = useStore()
  return (
    <>
      <Card title={isMac ? t('Menu bar') : t('Tray')}>
        <SettingSwitch
          name="closeToTray"
          label={isMac ? t('Keep running in the menu bar when the window is closed') : t('Keep running in the tray when the window is closed')}
          hint={t('Its icon shows the plan usage of each instance and opens them. Automatic 5-hour sessions and notifications go on while the window is closed. Quit from its menu.')}
        />
      </Card>

      <Card title={t('Notifications')}>
        <SettingSwitch
          name="notifications"
          label={t('Show notifications')}
          hint={t('When a Claude Code session needs you, when an instance has used 80% of a plan limit, when that limit resets, and when a login stops working. Only while the app runs.')}
        />
        {settings.notifications && !settings.checkUsage && (
          <Alert severity="info" sx={{ mt: 1 }}>
            {t('Checking plan usage is off (Settings → Privacy), so plan limits are not watched.')}
          </Alert>
        )}
      </Card>
    </>
  )
}
