import CleaningServicesOutlined from '@mui/icons-material/CleaningServicesOutlined'
import DeleteSweepOutlined from '@mui/icons-material/DeleteSweepOutlined'
import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined'
import RestoreFromTrashRounded from '@mui/icons-material/RestoreFromTrashRounded'
import {
  Box,
  Button,
  IconButton,
  Paper,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography
} from '@mui/material'
import type { ReactNode } from 'react'
import { api } from '../api'
import { absoluteTime, formatSize, relativeTime, tildePath } from '../format'
import { msg, rich, t } from '../i18n'
import { useStore } from '../store'
import { cleanError, EmptyState, InstanceAvatar, Mono, PageHeader } from './common'
import { CliMissing, matches } from './InstancesPage'

export function RemovedPage(): ReactNode {
  const { instances, removed, query, openDialog, restore, navigate, notify, system } = useStore()
  const rows = removed.filter((i) => matches(i, query))
  const total = removed.reduce((n, i) => n + i.sizeBytes, 0)

  return (
    <Box sx={{ p: 3, maxWidth: 1400 }}>
      <PageHeader
        title={t('Removed')}
        subtitle={rich(
          instances !== null && total > 0
            ? msg('Config folders kept by {command}. They still hold the login, history and settings. Restore one to get its command back, or prune them to free disk space ({size}).')
            : msg('Config folders kept by {command}. They still hold the login, history and settings. Restore one to get its command back, or prune them to free disk space.'),
          { command: <Mono>claude-instances rm</Mono>, size: formatSize(total) }
        )}
        actions={
          <Button
            color="error"
            variant="outlined"
            startIcon={<CleaningServicesOutlined />}
            disabled={removed.length === 0}
            onClick={() => openDialog({ kind: 'prune' })}
          >
            {t('Prune')}
          </Button>
        }
      />
      <CliMissing />

      <Paper sx={{ border: 1, borderColor: 'divider', overflow: 'hidden' }}>
        {instances !== null && rows.length === 0 ? (
          <EmptyState icon={<DeleteSweepOutlined />} title={removed.length === 0 ? t('Nothing here') : t('No matching folders')}>
            {removed.length === 0
              ? t('When you delete an instance but keep its config folder, it shows up here.')
              : t('Nothing matches your search.')}
          </EmptyState>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>{t('Name')}</TableCell>
                  <TableCell>{t('Account')}</TableCell>
                  <TableCell>{t('Last used')}</TableCell>
                  <TableCell>{t('Config folder')}</TableCell>
                  <TableCell align="right">{t('Size')}</TableCell>
                  <TableCell align="right">{t('Actions')}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {instances === null
                  ? [0, 1].map((k) => (
                      <TableRow key={k}>
                        {[120, 160, 90, 200, 50, 80].map((w, j) => (
                          <TableCell key={j}>
                            <Skeleton width={w} />
                          </TableCell>
                        ))}
                      </TableRow>
                    ))
                  : rows.map((i) => (
                      <TableRow key={i.name} hover sx={{ cursor: 'pointer' }} onClick={() => navigate({ page: 'instance', name: i.name })}>
                        <TableCell>
                          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                            <InstanceAvatar name={i.name} removed />
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                              {i.name}
                            </Typography>
                          </Stack>
                        </TableCell>
                        <TableCell>
                          {i.account ?? (
                            <Typography variant="body2" sx={{ color: 'text.disabled', fontStyle: 'italic' }}>
                              {t('Not logged in')}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell>
                          <Tooltip title={absoluteTime(i.lastUsed)}>
                            <span>{relativeTime(i.lastUsed)}</span>
                          </Tooltip>
                        </TableCell>
                        <TableCell>
                          <Mono sx={{ fontSize: 12.5 }}>{tildePath(i.config, system?.home)}</Mono>
                        </TableCell>
                        <TableCell align="right">{formatSize(i.sizeBytes)}</TableCell>
                        <TableCell align="right" onClick={(e) => e.stopPropagation()} sx={{ whiteSpace: 'nowrap' }}>
                          <Tooltip title={t('Restore (recreate its command)')}>
                            <IconButton size="small" color="primary" onClick={() => void restore(i.name)}>
                              <RestoreFromTrashRounded fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title={t('Open config folder')}>
                            <IconButton size="small" onClick={() => void api.openPath(i.config).catch((e) => notify(cleanError(e), 'error'))}>
                              <FolderOpenOutlined fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </TableCell>
                      </TableRow>
                    ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Paper>
    </Box>
  )
}
