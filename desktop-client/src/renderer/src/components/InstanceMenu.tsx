import BoltRounded from '@mui/icons-material/BoltRounded'
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded'
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded'
import DriveFileRenameOutlineRounded from '@mui/icons-material/DriveFileRenameOutlineRounded'
import FileCopyOutlined from '@mui/icons-material/FileCopyOutlined'
import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined'
import LockOutlined from '@mui/icons-material/LockOutlined'
import LoginRounded from '@mui/icons-material/LoginRounded'
import LogoutRounded from '@mui/icons-material/LogoutRounded'
import MoreVertRounded from '@mui/icons-material/MoreVertRounded'
import PlayCircleOutlineRounded from '@mui/icons-material/PlayCircleOutlineRounded'
import TuneRounded from '@mui/icons-material/TuneRounded'
import { Divider, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Tooltip } from '@mui/material'
import { useState, type ReactNode } from 'react'
import { actionAvailable, getAction } from '../../../shared/actions'
import { commandFor } from '../../../shared/names'
import type { Instance } from '../../../shared/types'
import { api } from '../api'
import { t } from '../i18n'
import { useStore } from '../store'
import { cleanError } from './common'

/** The "⋮" menu of an instance, used in the list and on the details page. */
export function InstanceMenu({ instance, running }: { instance: Instance; running: boolean }): ReactNode {
  const { openDialog, navigate, copy, notify, login, runAction } = useStore()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const close = (): void => setAnchor(null)
  const act = (fn: () => void) => () => {
    close()
    fn()
  }
  const name = instance.name
  const command = commandFor(name)
  const state = login[name]?.state
  const canLogOut = state !== undefined && state !== 'logged-out' && actionAvailable(getAction('logout')!, state)

  return (
    <>
      <Tooltip title={t('More actions')}>
        <IconButton
          size="small"
          aria-label={t('More actions')}
          onClick={(e) => {
            e.stopPropagation()
            setAnchor(e.currentTarget)
          }}
        >
          <MoreVertRounded fontSize="small" />
        </IconButton>
      </Tooltip>
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={close}
        onClick={(e) => e.stopPropagation()}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { minWidth: 230, border: 1, borderColor: 'divider' } } }}
      >
        <MenuItem onClick={act(() => openDialog({ kind: 'start', name }))}>
          <ListItemIcon>
            <PlayCircleOutlineRounded fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('Open with options…')}</ListItemText>
        </MenuItem>
        <MenuItem onClick={act(() => copy(command, t('Copied {name}', { name: command })))}>
          <ListItemIcon>
            <ContentCopyRounded fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('Copy command')}</ListItemText>
        </MenuItem>
        <MenuItem onClick={act(() => void api.openPath(instance.config).catch((e) => notify(cleanError(e), 'error')))}>
          <ListItemIcon>
            <FolderOpenOutlined fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('Open config folder')}</ListItemText>
        </MenuItem>
        <MenuItem onClick={act(() => navigate({ page: 'instance', name, tab: 'settings' }))}>
          <ListItemIcon>
            <TuneRounded fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('Edit {file}', { file: 'settings.json' })}</ListItemText>
        </MenuItem>
        <Divider />
        {state !== 'logged-in' && (
          <MenuItem onClick={act(() => void runAction(name, 'login'))}>
            <ListItemIcon>
              <LoginRounded fontSize="small" />
            </ListItemIcon>
            <ListItemText secondary={t('Opens a terminal')}>{state === 'logged-out' || state === undefined ? t('Log in') : t('Log in again')}</ListItemText>
          </MenuItem>
        )}
        {canLogOut && (
          <MenuItem onClick={act(() => void runAction(name, 'logout'))}>
            <ListItemIcon>
              <LogoutRounded fontSize="small" />
            </ListItemIcon>
            <ListItemText>{t('Log out…')}</ListItemText>
          </MenuItem>
        )}
        <MenuItem onClick={act(() => navigate({ page: 'instance', name, tab: 'actions' }))}>
          <ListItemIcon>
            <BoltRounded fontSize="small" />
          </ListItemIcon>
          <ListItemText secondary={t('Doctor, MCP servers, plugins…')}>{t('Claude Code actions')}</ListItemText>
        </MenuItem>
        <Divider />
        {!instance.main && (
          <MenuItem disabled={running} onClick={act(() => openDialog({ kind: 'rename', name }))}>
            <ListItemIcon>
              <DriveFileRenameOutlineRounded fontSize="small" />
            </ListItemIcon>
            <ListItemText secondary={running ? t('Close the instance first') : undefined}>{t('Rename…')}</ListItemText>
          </MenuItem>
        )}
        <MenuItem onClick={act(() => openDialog({ kind: 'clone', name }))}>
          <ListItemIcon>
            <FileCopyOutlined fontSize="small" />
          </ListItemIcon>
          <ListItemText secondary={instance.main ? t('New instance with a copy of this setup') : undefined}>{t('Clone…')}</ListItemText>
        </MenuItem>
        <Divider />
        {instance.main ? (
          <MenuItem disabled>
            <ListItemIcon>
              <LockOutlined fontSize="small" />
            </ListItemIcon>
            <ListItemText secondary={t('claude-instances never renames or removes it')}>{t('Your main Claude Code')}</ListItemText>
          </MenuItem>
        ) : (
          <MenuItem onClick={act(() => openDialog({ kind: 'delete', names: [name] }))} sx={{ color: 'error.main' }}>
            <ListItemIcon sx={{ color: 'inherit' }}>
              <DeleteOutlineRounded fontSize="small" />
            </ListItemIcon>
            <ListItemText>{t('Delete…')}</ListItemText>
          </MenuItem>
        )}
      </Menu>
    </>
  )
}
