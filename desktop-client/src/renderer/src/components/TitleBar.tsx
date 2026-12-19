import AutoAwesomeRounded from '@mui/icons-material/AutoAwesomeRounded'
import HelpOutlineRounded from '@mui/icons-material/HelpOutlineRounded'
import SearchRounded from '@mui/icons-material/SearchRounded'
import SettingsOutlined from '@mui/icons-material/SettingsOutlined'
import TerminalRounded from '@mui/icons-material/TerminalRounded'
import { Box, Button, IconButton, InputAdornment, InputBase, Stack, Tooltip, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { useEffect, useRef, type ReactNode } from 'react'
import { api, isMac, REPO_URL } from '../api'
import { t } from '../i18n'
import { useStore } from '../store'
import { Logo } from './common'

export const HEADER_HEIGHT = 48

export function TitleBar(): ReactNode {
  const { query, setQuery, navigate, view, consoleOpen, setConsoleOpen, assistantOpen, setAssistantOpen } = useStore()
  const searchRef = useRef<HTMLInputElement>(null)

  // Ctrl/Cmd+K focuses search, as in Docker Desktop.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchRef.current?.focus()
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '`') {
        e.preventDefault()
        setConsoleOpen(!consoleOpen)
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'i') {
        e.preventDefault()
        setAssistantOpen(!assistantOpen)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [consoleOpen, setConsoleOpen, assistantOpen, setAssistantOpen])

  return (
    <Box
      className="drag"
      sx={{
        height: HEADER_HEIGHT,
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        bgcolor: 'shell.header',
        borderBottom: 1,
        borderColor: 'divider'
      }}
      // Leaves room for the window controls. The system draws them on the same side in every
      // language, so this is not in sx, which is mirrored in Arabic.
      style={isMac ? { paddingLeft: 84, paddingRight: 12 } : { paddingLeft: 16, paddingRight: 148 }}
    >
      <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', width: 220, flexShrink: 0 }}>
        <Logo />
        <Typography sx={{ fontWeight: 700, fontSize: 14, letterSpacing: 0.1 }}>Claude Instances</Typography>
      </Stack>

      <Box sx={{ flex: 1, display: 'flex', justifyContent: 'center', px: 2 }}>
        <InputBase
          className="no-drag"
          inputRef={searchRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          placeholder={t('Search instances, accounts, folders')}
          startAdornment={
            <InputAdornment position="start">
              <SearchRounded fontSize="small" sx={{ color: 'text.secondary' }} />
            </InputAdornment>
          }
          endAdornment={
            <Typography variant="caption" sx={{ color: 'text.disabled', border: 1, borderColor: 'divider', borderRadius: 0.75, px: 0.75, lineHeight: '18px' }}>
              {isMac ? '⌘K' : 'Ctrl+K'}
            </Typography>
          }
          sx={{
            width: '100%',
            maxWidth: 520,
            height: 32,
            px: 1.25,
            fontSize: 13,
            borderRadius: 1.5,
            bgcolor: (t) => alpha(t.palette.text.primary, t.palette.mode === 'dark' ? 0.06 : 0.04),
            border: 1,
            borderColor: 'divider',
            '&.Mui-focused': { borderColor: 'primary.main' }
          }}
        />
      </Box>

      <Stack direction="row" spacing={0.5} className="no-drag" sx={{ alignItems: 'center' }}>
        <Tooltip title={`${t('Assistant')} (${isMac ? '⌘I' : 'Ctrl+I'})`}>
          <Button
            size="small"
            variant={assistantOpen ? 'contained' : 'outlined'}
            startIcon={<AutoAwesomeRounded />}
            onClick={() => setAssistantOpen(!assistantOpen)}
            aria-pressed={assistantOpen}
            aria-label={t('AI assistant')}
            sx={{ minWidth: 0, height: 28, px: 1.25, mr: 0.5 }}
          >
            {t('AI')}
          </Button>
        </Tooltip>
        <Tooltip title={`${t('Terminal')} (${isMac ? '⌘' : 'Ctrl+'}\`)`}>
          <IconButton size="small" onClick={() => setConsoleOpen(!consoleOpen)} color={consoleOpen ? 'primary' : 'default'}>
            <TerminalRounded fontSize="small" />
          </IconButton>
        </Tooltip>
        <Tooltip title={t('Documentation')}>
          <IconButton size="small" onClick={() => void api.openExternal(`${REPO_URL}#readme`)}>
            <HelpOutlineRounded fontSize="small" />
          </IconButton>
        </Tooltip>
        <Tooltip title={t('Settings')}>
          <IconButton size="small" onClick={() => navigate({ page: 'settings' })} color={view.page === 'settings' ? 'primary' : 'default'}>
            <SettingsOutlined fontSize="small" />
          </IconButton>
        </Tooltip>
      </Stack>
    </Box>
  )
}
