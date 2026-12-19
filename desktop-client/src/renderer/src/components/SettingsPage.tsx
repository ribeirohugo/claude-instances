import DarkModeOutlined from '@mui/icons-material/DarkModeOutlined'
import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined'
import LightModeOutlined from '@mui/icons-material/LightModeOutlined'
import RefreshRounded from '@mui/icons-material/RefreshRounded'
import SettingsBrightnessOutlined from '@mui/icons-material/SettingsBrightnessOutlined'
import {
  Alert,
  Box,
  Button,
  Chip,
  FormControlLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography
} from '@mui/material'
import { useState, type ReactNode } from 'react'
import { LANGUAGE_IDS, LANGUAGES, resolveLanguage, type LanguageSetting } from '../../../shared/languages'
import { isSessionMessage, MAX_SESSION_MESSAGE } from '../../../shared/planSession'
import { DEFAULT_SETTINGS, type TerminalSetting, type ThemeSetting } from '../../../shared/types'
import { api, isWindows, REPO_URL } from '../api'
import { msg, rich, t, tm } from '../i18n'
import { useStore } from '../store'
import { Mono, PageHeader } from './common'

function Card({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }): ReactNode {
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

function Row({ label, value }: { label: string; value: ReactNode }): ReactNode {
  return (
    <Stack direction="row" sx={{ py: 0.75 }}>
      <Typography variant="body2" sx={{ width: 170, color: 'text.secondary', flexShrink: 0 }}>
        {label}
      </Typography>
      <Typography variant="body2" component="div" sx={{ wordBreak: 'break-all' }}>
        {value}
      </Typography>
    </Stack>
  )
}

function MessageField(): ReactNode {
  const { settings, updateSettings } = useStore()
  const saved = settings.sessionMessage
  const [text, setText] = useState(saved)
  const value = text.trim()
  const valid = isSessionMessage(value)
  const save = (): void => {
    if (valid && value !== saved) void updateSettings({ sessionMessage: value })
  }
  return (
    <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start' }}>
      <Typography variant="body2" sx={{ width: 110, flexShrink: 0, pt: 1 }}>
        {t('Message')}
      </Typography>
      <TextField
        size="small"
        fullWidth
        value={text}
        error={!valid}
        helperText={valid ? t('Short is best: it uses a little of the session.') : t('Enter a message. It cannot start with /, which is a command and starts no session.')}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save()
        }}
        slotProps={{ htmlInput: { 'aria-label': t('Message to send'), maxLength: MAX_SESSION_MESSAGE } }}
      />
      {text !== DEFAULT_SETTINGS.sessionMessage && (
        <Button
          onClick={() => {
            setText(DEFAULT_SETTINGS.sessionMessage)
            void updateSettings({ sessionMessage: DEFAULT_SETTINGS.sessionMessage })
          }}
          sx={{ flexShrink: 0 }}
        >
          {t('Reset')}
        </Button>
      )}
    </Stack>
  )
}

export function SettingsPage(): ReactNode {
  const { settings, updateSettings, system, refreshSystem, refresh, installCli } = useStore()
  const [installing, setInstalling] = useState(false)
  const [cliPath, setCliPath] = useState(settings.cliPath)
  const [checking, setChecking] = useState(false)
  // When the saved path changes, reset the field to it (adjusting state during render, not in an effect).
  const [savedPath, setSavedPath] = useState(settings.cliPath)
  if (savedPath !== settings.cliPath) {
    setSavedPath(settings.cliPath)
    setCliPath(settings.cliPath)
  }

  const recheck = async (): Promise<void> => {
    setChecking(true)
    try {
      await refreshSystem()
      await refresh()
    } finally {
      setChecking(false)
    }
  }

  const isMac = system?.platform === 'darwin'
  const sourceLabel = { installed: msg('Installed'), bundled: msg('Bundled with the app'), custom: msg('Custom path'), none: msg('Not found') }

  return (
    <Box sx={{ p: 3, maxWidth: 860 }}>
      <PageHeader title={t('Settings')} subtitle={t('Preferences for this app. Instances themselves are configured on their own page.')} />
      <Stack spacing={2}>
        <Card
          title={t('Language')}
          description={t('System uses the language of your computer, or English when the app does not have it. What claude-instances and Claude Code print stays in English.')}
        >
          <Select
            size="small"
            value={settings.language}
            onChange={(e) => void updateSettings({ language: e.target.value as LanguageSetting })}
            inputProps={{ 'aria-label': t('Language') }}
            sx={{ minWidth: 300 }}
          >
            <MenuItem value="system">
              {t('System')} ({LANGUAGES[resolveLanguage('system', navigator.languages)]})
            </MenuItem>
            {LANGUAGE_IDS.map((id) => (
              <MenuItem key={id} value={id} lang={id}>
                {LANGUAGES[id]}
              </MenuItem>
            ))}
          </Select>
        </Card>

        <Card title={t('Appearance')}>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={settings.theme}
            onChange={(_e, v: ThemeSetting | null) => v && void updateSettings({ theme: v })}
          >
            <ToggleButton value="system" sx={{ gap: 1, px: 2 }}>
              <SettingsBrightnessOutlined fontSize="small" /> {t('System')}
            </ToggleButton>
            <ToggleButton value="light" sx={{ gap: 1, px: 2 }}>
              <LightModeOutlined fontSize="small" /> {t('Light')}
            </ToggleButton>
            <ToggleButton value="dark" sx={{ gap: 1, px: 2 }}>
              <DarkModeOutlined fontSize="small" /> {t('Dark')}
            </ToggleButton>
          </ToggleButtonGroup>
        </Card>

        <Card title={t('Opening instances')} description={t('Where “Open in terminal” starts Claude Code.')}>
          <Stack spacing={2}>
            {isWindows && (
              <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                <Typography variant="body2" sx={{ width: 160 }}>
                  {t('Terminal')}
                </Typography>
                <Select
                  size="small"
                  value={settings.terminal}
                  onChange={(e) => void updateSettings({ terminal: e.target.value as TerminalSetting })}
                  sx={{ minWidth: 300 }}
                >
                  <MenuItem value="auto">{t('Automatic')} ({system?.hasWindowsTerminal ? 'Windows Terminal' : t('Command Prompt window')})</MenuItem>
                  <MenuItem value="wt" disabled={system ? !system.hasWindowsTerminal : false}>
                    {t('Windows Terminal')}
                  </MenuItem>
                  <MenuItem value="console">{t('Command Prompt window')}</MenuItem>
                </Select>
              </Stack>
            )}
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
              <Typography variant="body2" sx={{ width: 160, flexShrink: 0 }}>
                {t('Start in folder')}
              </Typography>
              <TextField
                size="small"
                fullWidth
                value={settings.defaultCwd}
                placeholder={system ? `${system.home} (${t('home folder')})` : t('Home folder')}
                slotProps={{ input: { readOnly: true } }}
              />
              <Button
                startIcon={<FolderOpenOutlined />}
                onClick={async () => {
                  const dir = await api.pickFolder(settings.defaultCwd || undefined)
                  if (dir) await updateSettings({ defaultCwd: dir })
                }}
                sx={{ flexShrink: 0 }}
              >
                {t('Browse')}
              </Button>
              {settings.defaultCwd && (
                <Button onClick={() => void updateSettings({ defaultCwd: '' })} sx={{ flexShrink: 0 }}>
                  {t('Reset')}
                </Button>
              )}
            </Stack>
          </Stack>
        </Card>

        <Card
          title={t('Command line tool')}
          description={rich('Every change this app makes goes through {command}, so the app and your terminal always agree.', {
            command: <Mono>claude-instances</Mono>
          })}
        >
          {system && !system.cli.found && (
            <Alert severity="error" sx={{ mb: 1.5 }}>
              {system.cli.error && tm(system.cli.error)}
            </Alert>
          )}
          {system?.cli.installAction && (
            <Alert
              severity={system.cli.installAction === 'update' ? 'warning' : 'info'}
              sx={{ mb: 1.5 }}
              action={
                <Button
                  color="inherit"
                  size="small"
                  disabled={installing}
                  onClick={async () => {
                    setInstalling(true)
                    try {
                      await installCli()
                    } finally {
                      setInstalling(false)
                    }
                  }}
                >
                  {installing ? t('Installing…') : system.cli.installAction === 'update' ? t('Update') : t('Install')}
                </Button>
              }
            >
              {system.cli.installAction === 'update'
                ? rich('Your installed {command} is older than the copy bundled with the app, so the app uses the bundled one. Update it to use the same version in your terminal.', {
                    command: <Mono>{['claude-instances', system.cli.installed?.version].filter(Boolean).join(' ')}</Mono>
                  })
                : rich('Using the copy bundled with the app. Install the {command} command to also use it in your terminal.', {
                    command: <Mono>claude-instances</Mono>
                  })}
            </Alert>
          )}
          {system && !system.cli.binDirOnPath && (
            <Alert severity="warning" sx={{ mb: 1.5 }}>
              {rich('{folder} is not on your PATH, so terminals will not find {command} or the instance commands.', {
                folder: <Mono>{system.binDir}</Mono>,
                command: <Mono>claude-instances</Mono>
              })}
            </Alert>
          )}
          <Row
            label={t('In use')}
            value={
              system ? (
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Chip size="small" label={t(sourceLabel[system.cli.source])} color={system.cli.found ? 'success' : 'error'} variant="outlined" />
                  {system.cli.version && <span>{t('version {version}', { version: system.cli.version })}</span>}
                </Stack>
              ) : (
                '…'
              )
            }
          />
          <Row label={t('Program')} value={<Mono sx={{ fontSize: 12.5 }}>{system?.cli.path ?? '—'}</Mono>} />
          <Row label={t('Launchers folder')} value={<Mono sx={{ fontSize: 12.5 }}>{system?.binDir ?? '—'}</Mono>} />
          <Row label="Claude Code" value={system ? (system.claude.found ? t('version {version}', { version: system.claude.version ?? '' }) : t('Not found on PATH')) : '…'} />

          <Typography variant="body2" sx={{ mt: 2, mb: 1 }}>
            {t('Custom path')}{' '}
            <Typography component="span" variant="caption" sx={{ color: 'text.secondary' }}>
              ({t('leave empty to detect automatically')})
            </Typography>
          </Typography>
          <Stack direction="row" spacing={1}>
            <TextField
              size="small"
              fullWidth
              value={cliPath}
              onChange={(e) => setCliPath(e.target.value)}
              placeholder={isWindows ? '%USERPROFILE%\\.local\\bin\\claude-instances.exe' : '~/.local/bin/claude-instances'}
              slotProps={{ htmlInput: { style: { fontFamily: 'inherit' }, 'aria-label': t('Custom path') } }}
            />
            <Button
              onClick={async () => {
                const f = await api.pickFile({ program: t('claude-instances script'), all: t('All files') })
                if (f) setCliPath(f)
              }}
              sx={{ flexShrink: 0 }}
            >
              {t('Browse')}
            </Button>
            <Button variant="contained" disabled={cliPath === settings.cliPath} onClick={() => void updateSettings({ cliPath: cliPath.trim() })} sx={{ flexShrink: 0 }}>
              {t('Apply')}
            </Button>
          </Stack>
          <Button startIcon={<RefreshRounded />} onClick={() => void recheck()} disabled={checking} sx={{ mt: 1.5 }}>
            {checking ? t('Checking…') : t('Check again')}
          </Button>
        </Card>

        <Card
          title={t('Claude session')}
          description={t('The 5 hours of a Claude plan start with your first message. The app can send a tiny one, with the cheapest model at low effort, and only when no session is running.')}
        >
          <MessageField />
          <FormControlLabel
            sx={{ mt: 1.5 }}
            disabled={isMac || !settings.checkUsage}
            control={<Switch checked={settings.autoStartSession} onChange={(e) => void updateSettings({ autoStartSession: e.target.checked })} />}
            label={<Typography variant="body2">{t('Start sessions automatically')}</Typography>}
          />
          <Typography variant="caption" component="div" sx={{ color: 'text.secondary' }}>
            {rich(
              "While the app is open, sends the message for every instance with a subscription login, and your main {command}, as soon as its session is over. Each message uses a little of the plan, the weekly limit included. Off, only the button on an instance's page sends it.",
              { command: <Mono>claude</Mono> }
            )}
          </Typography>
          {(isMac || !settings.checkUsage) && (
            <Alert severity="info" sx={{ mt: 1 }}>
              {isMac
                ? t('Not available on macOS yet: the app cannot read there whether a session is running.')
                : t('Needs “Check plan usage” below, to know whether a session is running.')}
            </Alert>
          )}
        </Card>

        <Card title={t('Terminal panel')}>
          <FormControlLabel
            control={<Switch checked={settings.showBackground} onChange={(e) => void updateSettings({ showBackground: e.target.checked })} />}
            label={
              <Typography variant="body2">{t("Show the app's own background commands (listing and inspecting instances)")}</Typography>
            }
          />
        </Card>

        <Card
          title={t('Privacy')}
          description={rich(
            "The app has no telemetry. The only network request it makes on its own is the plan usage check, which sends each instance's OAuth token to {server}, the same server Claude Code uses, and nowhere else. Starting Claude sessions automatically, off by default, needs it.",
            { server: <Mono>api.anthropic.com</Mono> }
          )}
        >
          <FormControlLabel
            control={<Switch checked={settings.checkUsage} onChange={(e) => void updateSettings({ checkUsage: e.target.checked })} />}
            label={<Typography variant="body2">{t('Check plan usage (turn off to keep the app offline, unless you start a session or ask the assistant)')}</Typography>}
          />
        </Card>

        <Card title={t('About')}>
          <Row label="Claude Instances" value={system ? t('version {version}', { version: system.appVersion }) : '…'} />
          <Row label="Electron" value={system?.electronVersion ?? '…'} />
          <Row label={t('Settings stored in')} value={t("the app's user data folder")} />
          <Button sx={{ mt: 1 }} onClick={() => void api.openExternal(REPO_URL)}>
            {t('Project on GitHub')}
          </Button>
          <Typography variant="caption" sx={{ display: 'block', color: 'text.disabled', mt: 1 }}>
            {t('Not affiliated with Anthropic. Claude and Claude Code are products of Anthropic.')}
          </Typography>
        </Card>
      </Stack>
    </Box>
  )
}
