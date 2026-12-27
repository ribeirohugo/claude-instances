import createCache from '@emotion/cache'
import { CacheProvider } from '@emotion/react'
import { Alert, Box, CssBaseline, Snackbar, useMediaQuery } from '@mui/material'
import { ThemeProvider } from '@mui/material/styles'
import rtlPlugin from '@mui/stylis-plugin-rtl'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { isRtl } from '../../shared/languages'
import { api } from './api'
import { AssistantPanel } from './components/AssistantPanel'
import { ConsolePanel } from './components/ConsolePanel'
import { Dialogs } from './components/Dialogs'
import { HealthPage } from './components/HealthPage'
import { InstancePage } from './components/InstancePage'
import { InstancesPage } from './components/InstancesPage'
import { LibraryPage } from './components/LibraryPage'
import { ProjectsPage } from './components/ProjectsPage'
import { RemovedPage } from './components/RemovedPage'
import { SessionsPage } from './components/SessionsPage'
import { SettingsPage } from './components/SettingsPage'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { TitleBar } from './components/TitleBar'
import { language, t } from './i18n'
import { StoreProvider, useStore } from './store'
import { makeTheme } from './theme'

/** The styles as written, and mirrored for languages written from right to left. */
const ltrStyles = createCache({ key: 'css' })
const rtlStyles = createCache({ key: 'rtl', stylisPlugins: [rtlPlugin] })

function Page(): ReactNode {
  const { view } = useStore()
  switch (view.page) {
    case 'instance':
      return <InstancePage key={view.name} name={view.name} />
    case 'projects':
      return <ProjectsPage />
    case 'removed':
      return <RemovedPage />
    case 'sessions':
      return <SessionsPage />
    case 'library':
      return <LibraryPage />
    case 'health':
      return <HealthPage />
    case 'settings':
      return <SettingsPage />
    default:
      return <InstancesPage />
  }
}

function Notifications(): ReactNode {
  const { notice, dismissNotice } = useStore()
  // A new notice has a new id, so it opens until the user or the timer closes it.
  const [closedId, setClosedId] = useState<number | null>(null)
  const open = notice !== null && notice.id !== closedId
  const close = (): void => setClosedId(notice?.id ?? null)
  return (
    <Snackbar
      key={notice?.id}
      open={open}
      autoHideDuration={notice?.severity === 'error' ? 9000 : 4000}
      onClose={(_e, reason) => reason !== 'clickaway' && close()}
      slotProps={{ transition: { onExited: dismissNotice } }}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      sx={{ bottom: { xs: 44 } }}
    >
      <Alert severity={notice?.severity ?? 'info'} variant="filled" onClose={close} sx={{ maxWidth: 560 }}>
        {notice?.message}
      </Alert>
    </Snackbar>
  )
}

function Shell(): ReactNode {
  const { consoleOpen } = useStore()
  return (
    <Box sx={{ height: '100vh', display: 'flex', flexDirection: 'column', bgcolor: 'background.default' }}>
      <TitleBar />
      <Box sx={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <Sidebar />
        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <Box component="main" sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
            <Page />
          </Box>
          {consoleOpen && <ConsolePanel />}
        </Box>
        <AssistantPanel />
      </Box>
      <StatusBar />
      <Dialogs />
      <Notifications />
    </Box>
  )
}

function Themed(): ReactNode {
  const { settings } = useStore()
  const prefersDark = useMediaQuery('(prefers-color-scheme: dark)')
  const mode = settings.theme === 'system' ? (prefersDark ? 'dark' : 'light') : settings.theme
  const close = t('Close')
  const direction = isRtl(language()) ? 'rtl' : 'ltr'
  const theme = useMemo(() => makeTheme(mode, { close }, direction), [mode, close, direction])
  useEffect(() => {
    api.setTitleBarColors(theme.palette.shell.header, theme.palette.text.primary)
  }, [theme])
  return (
    <CacheProvider value={direction === 'rtl' ? rtlStyles : ltrStyles}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Shell />
      </ThemeProvider>
    </CacheProvider>
  )
}

export default function App(): ReactNode {
  return (
    <StoreProvider>
      <Themed />
    </StoreProvider>
  )
}
