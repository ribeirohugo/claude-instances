import AutoAwesomeOutlined from '@mui/icons-material/AutoAwesomeOutlined'
import ChatBubbleOutlineRounded from '@mui/icons-material/ChatBubbleOutlineRounded'
import DeleteSweepOutlined from '@mui/icons-material/DeleteSweepOutlined'
import FolderCopyOutlined from '@mui/icons-material/FolderCopyOutlined'
import HealthAndSafetyOutlined from '@mui/icons-material/HealthAndSafetyOutlined'
import LayersOutlined from '@mui/icons-material/LayersOutlined'
import MenuBookOutlined from '@mui/icons-material/MenuBookOutlined'
import { Box, Chip, List, ListItemButton, ListItemIcon, ListItemText, Stack, Typography } from '@mui/material'
import { alpha, type Theme } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { api, REPO_URL } from '../api'
import { rich, t } from '../i18n'
import { useStore, type View } from '../store'
import { healthCount } from './HealthPage'

function NavItem({
  icon,
  label,
  count,
  color,
  selected,
  onClick
}: {
  icon: ReactNode
  label: string
  count?: number
  /** A count that wants attention. */
  color?: 'error' | 'warning'
  selected: boolean
  onClick: () => void
}): ReactNode {
  return (
    <ListItemButton
      selected={selected}
      onClick={onClick}
      sx={{
        borderRadius: 1.5,
        mx: 1,
        mb: 0.25,
        py: 0.75,
        '&.Mui-selected': {
          bgcolor: (t) => alpha(t.palette.primary.main, t.palette.mode === 'dark' ? 0.16 : 0.1),
          color: 'primary.main',
          '& .MuiListItemIcon-root': { color: 'primary.main' }
        }
      }}
    >
      <ListItemIcon sx={{ minWidth: 34 }}>{icon}</ListItemIcon>
      <ListItemText primary={label} slotProps={{ primary: { sx: { fontSize: 13.5, fontWeight: 600 } } }} />
      {count !== undefined && (
        <Chip
          size="small"
          label={count}
          color={color}
          sx={{ height: 20, fontSize: 11, ...(color ? {} : { bgcolor: (t: Theme) => alpha(t.palette.text.primary, 0.08) }) }}
        />
      )}
    </ListItemButton>
  )
}

export function Sidebar(): ReactNode {
  const { view, navigate, active, removed, instances, system, health, projects } = useStore()
  const { problems, warnings } = healthCount(health?.checks)
  const is = (page: View['page']): boolean => view.page === page || (page === 'instances' && view.page === 'instance')
  const loaded = instances !== null

  return (
    <Box
      component="nav"
      sx={{
        width: 232,
        flexShrink: 0,
        bgcolor: 'shell.sidebar',
        borderRight: 1,
        borderColor: 'divider',
        display: 'flex',
        flexDirection: 'column',
        pt: 1.5
      }}
    >
      <List disablePadding>
        <NavItem
          icon={<LayersOutlined fontSize="small" />}
          label={t('Instances')}
          count={loaded ? active.length : undefined}
          selected={is('instances')}
          onClick={() => navigate({ page: 'instances' })}
        />
        <NavItem
          icon={<FolderCopyOutlined fontSize="small" />}
          label={t('Projects')}
          count={projects?.length}
          selected={is('projects')}
          onClick={() => navigate({ page: 'projects' })}
        />
        <NavItem
          icon={<ChatBubbleOutlineRounded fontSize="small" />}
          label={t('Sessions')}
          selected={is('sessions')}
          onClick={() => navigate({ page: 'sessions' })}
        />
        <NavItem
          icon={<AutoAwesomeOutlined fontSize="small" />}
          label={t('Skills & agents')}
          selected={is('library')}
          onClick={() => navigate({ page: 'library' })}
        />
        <NavItem
          icon={<HealthAndSafetyOutlined fontSize="small" />}
          label={t('Health')}
          count={problems + warnings > 0 ? problems + warnings : undefined}
          color={problems > 0 ? 'error' : 'warning'}
          selected={is('health')}
          onClick={() => navigate({ page: 'health' })}
        />
        <NavItem
          icon={<DeleteSweepOutlined fontSize="small" />}
          label={t('Removed')}
          count={loaded ? removed.length : undefined}
          selected={is('removed')}
          onClick={() => navigate({ page: 'removed' })}
        />
      </List>

      <Box sx={{ flex: 1 }} />

      <Box sx={{ m: 1.5, p: 1.5, borderRadius: 2, border: 1, borderColor: 'divider', bgcolor: 'background.paper' }}>
        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
          {t('Your original')}
        </Typography>
        <Typography
          variant="body2"
          onClick={() => navigate({ page: 'instance', name: 'main' })}
          sx={{ fontWeight: 600, cursor: 'pointer', '&:hover': { color: 'primary.main' } }}
        >
          <bdi dir="ltr">claude → ~/.claude</bdi>
        </Typography>
        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.5, lineHeight: 1.4 }}>
          {rich('Listed as {main}; never renamed or removed. Each instance has its own login, settings and history.', { main: <b>main</b> })}
        </Typography>
        <Stack
          direction="row"
          spacing={0.75}
          onClick={() => void api.openExternal(`${REPO_URL}#how-it-works`)}
          sx={{ alignItems: 'center', mt: 1, color: 'primary.main', cursor: 'pointer', '&:hover': { textDecoration: 'underline' } }}
        >
          <MenuBookOutlined sx={{ fontSize: 15 }} />
          <Typography variant="caption" sx={{ fontWeight: 600 }}>
            {t('How it works')}
          </Typography>
        </Stack>
        {system && (
          <Typography variant="caption" sx={{ color: 'text.disabled', display: 'block', mt: 1 }}>
            v{system.appVersion}
          </Typography>
        )}
      </Box>
    </Box>
  )
}
