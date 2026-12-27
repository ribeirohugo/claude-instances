import CheckCircleOutlineRounded from '@mui/icons-material/CheckCircleOutlineRounded'
import ErrorOutlineRounded from '@mui/icons-material/ErrorOutlineRounded'
import OpenInNewRounded from '@mui/icons-material/OpenInNewRounded'
import { Alert, Box, Button, LinearProgress, Paper, Stack, Typography } from '@mui/material'
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react'
import type { ConfigFile, ConfigFileContent } from '../../../shared/types'
import { api } from '../api'
import { getDraft, keepDraft } from '../drafts'
import { msg, t } from '../i18n'
import { useStore } from '../store'
import { MONO } from '../theme'
import { cleanError } from '../format'
import { ChoiceDialog } from './common'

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

/** Edits one of the config files, or another file, with the hint to show for it. */
export function ConfigEditor({ name, file, hint, running }: { name: string; file: string; hint?: string; running: boolean }): ReactNode {
  const { notify } = useStore()
  const [loaded, setLoaded] = useState<ConfigFileContent | null>(null)
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Saving found the file changed on disk: this is it now. */
  const [conflict, setConflict] = useState<ConfigFileContent | null>(null)
  /** The file changed on disk while there were unsaved changes here. */
  const [changed, setChanged] = useState<ConfigFileContent | null>(null)
  const [askOpen, setAskOpen] = useState(false)
  const isJson = file.endsWith('.json')
  const loadedRef = useRef(loaded)
  const textRef = useRef(text)
  useEffect(() => {
    loadedRef.current = loaded
    textRef.current = text
    if (loaded) keepDraft(name, file, loaded, text)
  }, [name, file, loaded, text])

  /** Shows the file as it is on disk, dropping unsaved changes. */
  const take = useCallback((c: ConfigFileContent) => {
    setLoaded(c)
    setText(c.text)
    setChanged(null)
    setConflict(null)
  }, [])

  // State is only set once the file has been read, never synchronously.
  const load = useCallback(
    () =>
      api.readConfigFile(name, file).then(
        (c) => {
          take(c)
          setError(null)
        },
        (err: unknown) => setError(cleanError(err))
      ),
    [name, file, take]
  )

  // Opened: with the unsaved changes of last time, if there are any.
  useEffect(() => {
    void api.readConfigFile(name, file).then(
      (c) => {
        const draft = getDraft(name, file)
        take(c)
        if (!draft) return
        setText(draft.text)
        if (draft.loaded.version === c.version) return
        setLoaded({ ...draft.loaded, path: c.path })
        setChanged(c)
      },
      (err: unknown) => setError(cleanError(err))
    )
  }, [name, file, take])

  // Back from another editor: show its change, or say there is one when it
  // would replace unsaved changes here.
  useEffect(() => {
    const onFocus = (): void => {
      void api.readConfigFile(name, file).then(
        (c) => {
          const l = loadedRef.current
          if (!l) return
          if (c.version === l.version) return setChanged(null)
          if (textRef.current === l.text) take(c)
          else setChanged(c)
        },
        () => undefined
      )
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [name, file, take])

  const dirty = loaded !== null && text !== loaded.text
  const problem = isJson ? jsonProblem(text) : null

  /** Saves over the version `base` of the file; another one on disk is a conflict. */
  const save = useCallback(
    async (base = loaded?.version ?? null): Promise<boolean> => {
      if (!loaded || problem) return false
      setSaving(true)
      try {
        const r = await api.writeConfigFile(name, file, text, base)
        if (!r.saved) {
          setConflict(r.current)
          return false
        }
        setLoaded(r.current)
        setChanged(null)
        setConflict(null)
        notify(running ? t('Saved {file}. Restart the instance if a change does not apply.', { file }) : t('Saved {file}', { file }), 'success')
        return true
      } catch (err) {
        notify(cleanError(err), 'error')
        return false
      } finally {
        setSaving(false)
      }
    },
    [loaded, problem, name, file, text, running, notify]
  )

  const openInEditor = (): void => {
    setAskOpen(false)
    void api.openConfigFile(name, file).then(load, (e) => notify(cleanError(e), 'error'))
  }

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
            {t(hint ?? HINTS[file as ConfigFile])}
          </Typography>
          <Typography variant="caption" sx={{ color: 'text.disabled', fontFamily: MONO }} noWrap component="div">
            <bdi dir="ltr">{loaded.path}</bdi>
            {!loaded.exists && ` (${t('does not exist yet, saving creates it')})`}
          </Typography>
        </Box>
        <Button
          size="small"
          startIcon={<OpenInNewRounded />}
          onClick={() => (dirty ? setAskOpen(true) : openInEditor())}
        >
          {t('Open in editor')}
        </Button>
      </Stack>

      {changed && (
        <Alert
          severity="warning"
          action={
            <Button color="inherit" size="small" onClick={() => take(changed)}>
              {t('Use the file on disk')}
            </Button>
          }
        >
          {t('{file} changed on disk', { file })}
        </Alert>
      )}

      <Paper sx={{ border: 1, borderColor: problem ? 'error.main' : 'divider', overflow: 'hidden' }}>
        <Box
          component="textarea"
          dir="ltr"
          value={text}
          spellCheck={false}
          placeholder={isJson ? '{\n}' : hint ? '' : '# Instructions for Claude Code'}
          onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setText(e.target.value)}
          onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
              e.preventDefault()
              if (dirty) void save()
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

      {conflict && (
        <ChoiceDialog
          title={t('{file} changed on disk', { file })}
          onClose={() => setConflict(null)}
          choices={[
            { label: t('Use the file on disk'), onClick: () => take(conflict) },
            { label: t('Save mine anyway'), main: true, danger: true, onClick: () => void save(conflict.version) }
          ]}
        >
          <Typography variant="body2">
            {t('It was changed after you opened it here, perhaps by {ai} or another editor. Saving your version overwrites that change.', {
              ai: 'Claude Code'
            })}
          </Typography>
        </ChoiceDialog>
      )}

      {askOpen && (
        <ChoiceDialog
          title={t('Unsaved changes')}
          onClose={() => setAskOpen(false)}
          choices={[
            { label: t('Discard and open'), danger: true, onClick: openInEditor },
            { label: t('Save and open'), main: true, onClick: () => void save().then((ok) => ok && openInEditor()) }
          ]}
        >
          <Typography variant="body2">{t('Your editor opens the file as it is on disk, without your unsaved changes here.')}</Typography>
        </ChoiceDialog>
      )}
    </Stack>
  )
}
