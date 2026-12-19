import CheckCircleOutlineRounded from '@mui/icons-material/CheckCircleOutlineRounded'
import ErrorOutlineRounded from '@mui/icons-material/ErrorOutlineRounded'
import OpenInNewRounded from '@mui/icons-material/OpenInNewRounded'
import { Alert, Box, Button, LinearProgress, Paper, Stack, Typography } from '@mui/material'
import { useCallback, useEffect, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react'
import type { ConfigFile } from '../../../shared/types'
import { api } from '../api'
import { msg, t } from '../i18n'
import { useStore } from '../store'
import { MONO } from '../theme'
import { cleanError } from './common'

const HINTS: Record<ConfigFile, string> = {
  'settings.json': msg(
    'Permissions, hooks, environment variables, model and status line for this instance only. The name badge is here too, as statusLine and companyAnnouncements.'
  ),
  'CLAUDE.md': msg('Instructions Claude Code reads in every project when it runs as this instance (its global memory).'),
  'keybindings.json': msg('Custom keyboard shortcuts for this instance.')
}

function jsonProblem(text: string): string | null {
  if (!text.trim()) return null
  try {
    JSON.parse(text)
    return null
  } catch (err) {
    return (err as Error).message
  }
}

export function ConfigEditor({ name, file, running }: { name: string; file: ConfigFile; running: boolean }): ReactNode {
  const { notify } = useStore()
  const [loaded, setLoaded] = useState<{ path: string; exists: boolean; text: string } | null>(null)
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const isJson = file.endsWith('.json')

  // State is only set once the file has been read, never synchronously.
  const load = useCallback(
    () =>
      api.readConfigFile(name, file).then(
        (c) => {
          setLoaded(c)
          setText(c.text)
          setError(null)
        },
        (err: unknown) => setError(cleanError(err))
      ),
    [name, file]
  )

  useEffect(() => {
    void load()
  }, [load])

  const dirty = loaded !== null && text !== loaded.text
  const problem = isJson ? jsonProblem(text) : null

  const save = useCallback(async () => {
    if (!dirty || problem) return
    setSaving(true)
    try {
      await api.writeConfigFile(name, file, text)
      setLoaded((l) => (l ? { ...l, exists: true, text } : l))
      notify(running ? t('Saved {file}. Restart the instance if a change does not apply.', { file }) : t('Saved {file}', { file }), 'success')
    } catch (err) {
      notify(cleanError(err), 'error')
    } finally {
      setSaving(false)
    }
  }, [dirty, problem, name, file, text, running, notify])

  const format = (): void => {
    try {
      setText(JSON.stringify(JSON.parse(text), null, 2) + '\n')
    } catch {
      // The error is already shown.
    }
  }

  if (error) return <Alert severity="error">{error}</Alert>
  if (!loaded) return <LinearProgress />

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t(HINTS[file])}
          </Typography>
          <Typography variant="caption" sx={{ color: 'text.disabled', fontFamily: MONO }} noWrap component="div">
            <bdi dir="ltr">{loaded.path}</bdi>
            {!loaded.exists && ` (${t('does not exist yet, saving creates it')})`}
          </Typography>
        </Box>
        <Button
          size="small"
          startIcon={<OpenInNewRounded />}
          onClick={() => void api.openConfigFile(name, file).then(load, (e) => notify(cleanError(e), 'error'))}
        >
          {t('Open in editor')}
        </Button>
      </Stack>

      <Paper sx={{ border: 1, borderColor: problem ? 'error.main' : 'divider', overflow: 'hidden' }}>
        <Box
          component="textarea"
          dir="ltr"
          value={text}
          spellCheck={false}
          placeholder={isJson ? '{\n}' : '# Instructions for Claude Code'}
          onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setText(e.target.value)}
          onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
              e.preventDefault()
              void save()
            }
            if (e.key === 'Tab') {
              e.preventDefault()
              const t = e.currentTarget
              const { selectionStart: s, selectionEnd: end } = t
              setText(text.slice(0, s) + '  ' + text.slice(end))
              requestAnimationFrame(() => t.setSelectionRange(s + 2, s + 2))
            }
          }}
          sx={{
            display: 'block',
            width: '100%',
            minHeight: 360,
            height: 'calc(100vh - 470px)',
            resize: 'vertical',
            border: 0,
            outline: 0,
            p: 2,
            m: 0,
            bgcolor: 'shell.code',
            color: 'text.primary',
            fontFamily: MONO,
            fontSize: 13,
            lineHeight: 1.6,
            tabSize: 2
          }}
        />
      </Paper>

      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        {problem ? (
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', color: 'error.main', minWidth: 0 }}>
            <ErrorOutlineRounded fontSize="small" />
            <Typography variant="body2" noWrap>
              {t('Invalid JSON')}: {problem}
            </Typography>
          </Stack>
        ) : dirty ? (
          <Typography variant="body2" sx={{ color: 'warning.main' }}>
            {t('Unsaved changes')}
          </Typography>
        ) : (
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', color: 'text.secondary' }}>
            <CheckCircleOutlineRounded fontSize="small" />
            <Typography variant="body2">{loaded.exists ? t('Saved') : t('Empty')}</Typography>
          </Stack>
        )}
        <Box sx={{ flex: 1 }} />
        {isJson && (
          <Button onClick={format} disabled={!!problem || !text.trim()}>
            {t('Format')}
          </Button>
        )}
        <Button onClick={() => setText(loaded.text)} disabled={!dirty}>
          {t('Revert')}
        </Button>
        <Button variant="contained" onClick={() => void save()} disabled={!dirty || !!problem || saving}>
          {saving ? t('Saving…') : t('Save')}
        </Button>
      </Stack>
    </Stack>
  )
}
