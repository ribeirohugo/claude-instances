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
import { isSessionMessage, MAX_SESSION_MESSAGE } from '../../../shared/planSession'
import { DEFAULT_SETTINGS, type TerminalSetting, type ThemeSetting } from '../../../shared/types'
import { api, isWindows, REPO_URL } from '../api'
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
        Message
      </Typography>
      <TextField
        size="small"
        fullWidth
        value={text}
        error={!valid}
        helperText={valid ? 'Short is best: it uses a little of the session.' : 'Enter a message. It cannot start with /, which is a command and starts no session.'}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save()
        }}
        slotProps={{ htmlInput: { 'aria-label': 'Message to send', maxLength: MAX_SESSION_MESSAGE } }}
      />
      {text !== DEFAULT_SETTINGS.sessionMessage && (
        <Button
          onClick={() => {
            setText(DEFAULT_SETTINGS.sessionMessage)
            void updateSettings({ sessionMessage: DEFAULT_SETTINGS.sessionMessage })
          }}
          sx={{ flexShrink: 0 }}
        >
          Reset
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
  const sourceLabel = { installed: 'Installed', bundled: 'Bundled with the app', custom: 'Custom path', none: 'Not found' }

  return (
    <Box sx={{ p: 3, maxWidth: 860 }}>
      <PageHeader title="Settings" subtitle="Preferences for this app. Instances themselves are configured on their own page." />
      <Stack spacing={2}>
        <Card title="Appearance">
          <ToggleButtonGroup
            exclusive
            size="small"
            value={settings.theme}
            onChange={(_e, v: ThemeSetting | null) => v && void updateSettings({ theme: v })}
          >
            <ToggleButton value="system" sx={{ gap: 1, px: 2 }}>
              <SettingsBrightnessOutlined fontSize="small" /> System
            </ToggleButton>
            <ToggleButton value="light" sx={{ gap: 1, px: 2 }}>
              <LightModeOutlined fontSize="small" /> Light
            </ToggleButton>
            <ToggleButton value="dark" sx={{ gap: 1, px: 2 }}>
              <DarkModeOutlined fontSize="small" /> Dark
            </ToggleButton>
          </ToggleButtonGroup>
        </Card>

        <Card title="Opening instances" description="Where “Open in terminal” starts Claude Code.">
          <Stack spacing={2}>
            {isWindows && (
              <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                <Typography variant="body2" sx={{ width: 160 }}>
                  Terminal
                </Typography>
                <Select
                  size="small"
                  value={settings.terminal}
                  onChange={(e) => void updateSettings({ terminal: e.target.value as TerminalSetting })}
                  sx={{ minWidth: 300 }}
                >
                  <MenuItem value="auto">Automatic {system?.hasWindowsTerminal ? '(Windows Terminal)' : '(Command Prompt window)'}</MenuItem>
                  <MenuItem value="wt" disabled={system ? !system.hasWindowsTerminal : false}>
                    Windows Terminal
                  </MenuItem>
                  <MenuItem value="console">Command Prompt window</MenuItem>
                </Select>
              </Stack>
            )}
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
              <Typography variant="body2" sx={{ width: 160, flexShrink: 0 }}>
                Start in folder
              </Typography>
              <TextField
                size="small"
                fullWidth
                value={settings.defaultCwd}
                placeholder={system ? `${system.home} (home folder)` : 'Home folder'}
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
                Browse
              </Button>
              {settings.defaultCwd && (
                <Button onClick={() => void updateSettings({ defaultCwd: '' })} sx={{ flexShrink: 0 }}>
                  Reset
                </Button>
              )}
            </Stack>
          </Stack>
        </Card>

        <Card
          title="Command line tool"
          description={
            <>
              Every change this app makes goes through <Mono>claude-instances</Mono>, so the app and your terminal always agree.
            </>
          }
        >
          {system && !system.cli.found && (
            <Alert severity="error" sx={{ mb: 1.5 }}>
              {system.cli.error}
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
                  {installing ? 'Installing…' : system.cli.installAction === 'update' ? 'Update' : 'Install'}
                </Button>
              }
            >
              {system.cli.installAction === 'update' ? (
                <>
                  Your installed <Mono>claude-instances</Mono>
                  {system.cli.installed?.version ? ` (${system.cli.installed.version})` : ''} is older than the copy bundled with the app, so the
                  app uses the bundled one. Update it to use the same version in your terminal.
                </>
              ) : (
                <>
                  Using the copy bundled with the app. Install the <Mono>claude-instances</Mono> command to also use it in your terminal.
                </>
              )}
            </Alert>
          )}
          {system && !system.cli.binDirOnPath && (
            <Alert severity="warning" sx={{ mb: 1.5 }}>
              <Mono>{system.binDir}</Mono> is not on your PATH, so terminals will not find <Mono>claude-instances</Mono> or the instance commands.
            </Alert>
          )}
          <Row
            label="In use"
            value={
              system ? (
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Chip size="small" label={sourceLabel[system.cli.source]} color={system.cli.found ? 'success' : 'error'} variant="outlined" />
                  {system.cli.version && <span>version {system.cli.version}</span>}
                </Stack>
              ) : (
                '…'
              )
            }
          />
          <Row label="Program" value={<Mono sx={{ fontSize: 12.5 }}>{system?.cli.path ?? '—'}</Mono>} />
          <Row label="Launchers folder" value={<Mono sx={{ fontSize: 12.5 }}>{system?.binDir ?? '—'}</Mono>} />
          <Row label="Claude Code" value={system ? (system.claude.found ? `version ${system.claude.version}` : 'Not found on PATH') : '…'} />

          <Typography variant="body2" sx={{ mt: 2, mb: 1 }}>
            Custom path <Typography component="span" variant="caption" sx={{ color: 'text.secondary' }}>(leave empty to detect automatically)</Typography>
          </Typography>
          <Stack direction="row" spacing={1}>
            <TextField
              size="small"
              fullWidth
              value={cliPath}
              onChange={(e) => setCliPath(e.target.value)}
              placeholder={isWindows ? '%USERPROFILE%\\.local\\bin\\claude-instances.exe' : '~/.local/bin/claude-instances'}
              slotProps={{ htmlInput: { style: { fontFamily: 'inherit' } } }}
            />
            <Button
              onClick={async () => {
                const f = await api.pickFile()
                if (f) setCliPath(f)
              }}
              sx={{ flexShrink: 0 }}
            >
              Browse
            </Button>
            <Button variant="contained" disabled={cliPath === settings.cliPath} onClick={() => void updateSettings({ cliPath: cliPath.trim() })} sx={{ flexShrink: 0 }}>
              Apply
            </Button>
          </Stack>
          <Button startIcon={<RefreshRounded />} onClick={() => void recheck()} disabled={checking} sx={{ mt: 1.5 }}>
            {checking ? 'Checking…' : 'Check again'}
          </Button>
        </Card>

        <Card
          title="Claude session"
          description="The 5 hours of a Claude plan start with your first message. The app can send a tiny one, with the cheapest model at low effort, and only when no session is running."
        >
          <MessageField />
          <FormControlLabel
            sx={{ mt: 1.5 }}
            disabled={isMac || !settings.checkUsage}
            control={<Switch checked={settings.autoStartSession} onChange={(e) => void updateSettings({ autoStartSession: e.target.checked })} />}
            label={<Typography variant="body2">Start sessions automatically</Typography>}
          />
          <Typography variant="caption" component="div" sx={{ color: 'text.secondary' }}>
            While the app is open, sends the message for every instance with a subscription login, and your main <Mono>claude</Mono>, as soon as its
            session is over. Each message uses a little of the plan, the weekly limit included. Off, only the button on an instance's page sends it.
          </Typography>
          {(isMac || !settings.checkUsage) && (
            <Alert severity="info" sx={{ mt: 1 }}>
              {isMac
                ? 'Not available on macOS yet: the app cannot read there whether a session is running.'
                : 'Needs “Check plan usage” below, to know whether a session is running.'}
            </Alert>
          )}
        </Card>

        <Card title="Terminal panel">
          <FormControlLabel
            control={<Switch checked={settings.showBackground} onChange={(e) => void updateSettings({ showBackground: e.target.checked })} />}
            label={
              <Typography variant="body2">
                Show the app's own background commands (listing and inspecting instances)
              </Typography>
            }
          />
        </Card>

        <Card
          title="Privacy"
          description={
            <>
              The app has no telemetry. The only network request it makes on its own is the plan usage check, which sends each instance's OAuth token to{' '}
              <Mono>api.anthropic.com</Mono>, the same server Claude Code uses, and nowhere else. Starting Claude sessions automatically, off by default, needs it.
            </>
          }
        >
          <FormControlLabel
            control={<Switch checked={settings.checkUsage} onChange={(e) => void updateSettings({ checkUsage: e.target.checked })} />}
            label={<Typography variant="body2">Check plan usage (turn off to keep the app offline, unless you start a session or ask the assistant)</Typography>}
          />
        </Card>

        <Card title="About">
          <Row label="Claude Instances" value={system ? `version ${system.appVersion}` : '…'} />
          <Row label="Electron" value={system?.electronVersion ?? '…'} />
          <Row label="Settings stored in" value="the app's user data folder" />
          <Button sx={{ mt: 1 }} onClick={() => void api.openExternal(REPO_URL)}>
            Project on GitHub
          </Button>
          <Typography variant="caption" sx={{ display: 'block', color: 'text.disabled', mt: 1 }}>
            Not affiliated with Anthropic. Claude and Claude Code are products of Anthropic.
          </Typography>
        </Card>
      </Stack>
    </Box>
  )
}
