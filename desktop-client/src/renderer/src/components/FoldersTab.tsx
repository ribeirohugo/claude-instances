import FolderOffOutlined from '@mui/icons-material/FolderOffOutlined'
import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined'
import { Alert, Box, Button, Checkbox, Chip, IconButton, Paper, Skeleton, Stack, Tooltip, Typography } from '@mui/material'
import { useEffect, useState, type ReactNode } from 'react'
import { commandFor } from '../../../shared/names'
import { stillCovering } from '../../../shared/trust'
import type { Instance, TrustedFolder } from '../../../shared/types'
import { api } from '../api'
import { cleanError, tildePath } from '../format'
import { t, tn } from '../i18n'
import { useStore } from '../store'
import { ChoiceDialog, EmptyState, Mono } from './common'

/** What to know about a folder, as a label with an explanation. */
function Notes({ folder }: { folder: TrustedFolder }): ReactNode {
  return (
    <>
      {folder.risk === 'private' && (
        <Tooltip title={t('It can hold logins, cookies or keys.')}>
          <Chip size="small" variant="outlined" color="error" label={t('Private data')} />
        </Tooltip>
      )}
      {folder.risk === 'broad' && (
        <Tooltip title={t('It holds several projects, or your whole home folder. New ones in it can be trusted too.')}>
          <Chip size="small" variant="outlined" color="warning" label={t('Broad')} />
        </Tooltip>
      )}
      {!folder.exists && (
        <Tooltip title={t('It was deleted or moved, or its disk is not connected.')}>
          <Chip size="small" variant="outlined" label={t('Not found')} />
        </Tooltip>
      )}
    </>
  )
}

/** The folders this instance trusts, and a way to make it ask again. */
export function FoldersTab({ instance, running }: { instance: Instance; running: boolean }): ReactNode {
  const { system, notify } = useStore()
  const name = instance.name
  const command = commandFor(name)
  const [folders, setFolders] = useState<TrustedFolder[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)

  // Again when Claude Code stops: it may have asked about a folder.
  useEffect(() => {
    let alive = true
    void api.getTrustedFolders(name).then(
      (list) => {
        if (!alive) return
        setFolders(list)
        setError(null)
        setSelected((s) => s.filter((p) => list.some((f) => f.path === p)))
      },
      (err: unknown) => alive && setError(cleanError(err))
    )
    return () => {
      alive = false
    }
  }, [name, running])

  const untrust = async (): Promise<void> => {
    setConfirm(false)
    setBusy(true)
    try {
      setFolders(await api.untrustFolders(name, selected))
      notify(tn(selected.length, '{name} no longer trusts {n} folder', '{name} no longer trusts {n} folders', { name: command }), 'success')
      setSelected([])
    } catch (err) {
      notify(cleanError(err), 'error')
    } finally {
      setBusy(false)
    }
  }

  if (error) return <Alert severity="error">{error}</Alert>
  if (!folders) return <Skeleton variant="rounded" height={200} />
  if (folders.length === 0) {
    return (
      <EmptyState icon={<FolderOpenOutlined />} title={t('No trusted folders')}>
        {t('When Claude Code asks whether you trust a folder and you say yes, it appears here.')}
      </EmptyState>
    )
  }

  const all = folders.map((f) => f.path)
  const missing = folders.filter((f) => !f.exists).map((f) => f.path)
  const above = stillCovering(selected, all, api.platform)
  const toggle = (path: string): void => setSelected(selected.includes(path) ? selected.filter((p) => p !== path) : [...selected, path])

  return (
    <Stack spacing={2}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('Claude Code starts in these folders without asking whether you trust them. The settings of a project in them can run commands on your computer.')}
      </Typography>
      {running && <Alert severity="info">{t('Close {name} first. While it runs it writes the same file, which could undo the change.', { name: command })}</Alert>}

      <Paper sx={{ border: 1, borderColor: 'divider' }}>
        <Stack direction="row" sx={{ alignItems: 'center', px: 1, py: 0.5, borderBottom: 1, borderColor: 'divider' }}>
          <Checkbox
            size="small"
            disabled={running || busy}
            checked={selected.length === all.length}
            indeterminate={selected.length > 0 && selected.length < all.length}
            onChange={(e) => setSelected(e.target.checked ? all : [])}
            slotProps={{ input: { 'aria-label': t('Select all') } }}
          />
          <Typography variant="caption" sx={{ color: 'text.secondary', flex: 1 }}>
            {tn(all.length, '{n} trusted folder', '{n} trusted folders')}
          </Typography>
          {missing.length > 0 && (
            <Button size="small" disabled={running || busy} onClick={() => setSelected(missing)}>
              {t('Select those not found')}
            </Button>
          )}
        </Stack>
        {folders.map((f) => (
          <Stack
            key={f.path}
            direction="row"
            spacing={1}
            sx={{ alignItems: 'center', px: 1, py: 0.25, borderBottom: 1, borderColor: 'divider', '&:last-of-type': { borderBottom: 0 } }}
          >
            <Checkbox
              size="small"
              disabled={running || busy}
              checked={selected.includes(f.path)}
              onChange={() => toggle(f.path)}
              slotProps={{ input: { 'aria-label': f.path } }}
            />
            <Mono sx={{ flex: 1, minWidth: 0, fontSize: 13, wordBreak: 'break-all', color: f.exists ? 'text.primary' : 'text.disabled' }}>
              {tildePath(f.path, system?.home)}
            </Mono>
            <Notes folder={f} />
            <Tooltip title={f.exists ? t('Open folder') : ''}>
              <span>
                <IconButton
                  size="small"
                  disabled={!f.exists}
                  aria-label={t('Open folder')}
                  onClick={() => void api.openPath(f.path).catch((e) => notify(cleanError(e), 'error'))}
                >
                  {f.exists ? <FolderOpenOutlined fontSize="small" /> : <FolderOffOutlined fontSize="small" />}
                </IconButton>
              </span>
            </Tooltip>
          </Stack>
        ))}
      </Paper>

      <Box>
        <Button variant="contained" disabled={selected.length === 0 || running || busy} onClick={() => setConfirm(true)}>
          {t('Stop trusting…')}
        </Button>
      </Box>

      {confirm && (
        <ChoiceDialog
          title={tn(selected.length, 'Stop trusting {n} folder?', 'Stop trusting {n} folders?')}
          onClose={() => setConfirm(false)}
          choices={[{ label: t('Stop trusting'), main: true, onClick: () => void untrust() }]}
        >
          <Typography variant="body2">
            {t('Claude Code asks again the next time {name} starts there. The folders, their files and your sessions stay.', { name: command })}
          </Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5, maxHeight: 240, overflow: 'auto' }}>
            {selected.map((p) => (
              <li key={p}>
                <Mono>{tildePath(p, system?.home)}</Mono>
              </li>
            ))}
          </Box>
          {above.length > 0 && (
            <Alert severity="warning">
              {t('Some of these stay trusted, because a folder above them is: {folders}', { folders: above.map((p) => tildePath(p, system?.home)).join(', ') })}
            </Alert>
          )}
        </ChoiceDialog>
      )}
    </Stack>
  )
}
