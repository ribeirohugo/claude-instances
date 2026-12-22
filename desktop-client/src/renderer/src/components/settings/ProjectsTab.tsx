import AddRounded from '@mui/icons-material/AddRounded'
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded'
import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined'
import { Box, Button, IconButton, MenuItem, Select, Stack, TextField, Tooltip, Typography } from '@mui/material'
import { useEffect, useState, type ReactNode } from 'react'
import type { FolderRule } from '../../../../shared/types'
import { api } from '../../api'
import { tildePath } from '../../format'
import { rich, t, tn } from '../../i18n'
import { useStore } from '../../store'
import { Mono } from '../common'
import { Card } from './parts'

function FolderRules(): ReactNode {
  const { settings, updateSettings, active, managed, system } = useStore()
  // Edited here, saved when a field is left: not at every key.
  const [rules, setRules] = useState<FolderRule[]>(settings.folderRules)
  const [synced, setSynced] = useState(settings.folderRules)
  if (synced !== settings.folderRules) {
    setSynced(settings.folderRules)
    setRules(settings.folderRules)
  }
  const save = (next: FolderRule[]): void => {
    setRules(next)
    void updateSettings({ folderRules: next.filter((r) => r.pattern.trim()) })
  }
  const set = (i: number, rule: Partial<FolderRule>): FolderRule[] => rules.map((r, j) => (j === i ? { ...r, ...rule } : r))
  const names = active.map((i) => i.name)

  return (
    <Card
      title={t('Folder rules')}
      description={rich(
        'Link project folders to instances. When you open an instance in a folder linked to another instance, the app asks first. A folder covers its subfolders; {star} is any one folder name, so {example} covers each project in ~/work.',
        { star: <Mono>*</Mono>, example: <Mono>~/work/*</Mono> }
      )}
    >
      <Stack spacing={1.25}>
        {rules.map((rule, i) => (
          <Stack key={i} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <TextField
              size="small"
              fullWidth
              value={rule.pattern}
              placeholder="~/work/*"
              onChange={(e) => setRules(set(i, { pattern: e.target.value }))}
              onBlur={() => save(rules)}
              slotProps={{ htmlInput: { spellCheck: false, dir: 'ltr', 'aria-label': t('Folder') } }}
            />
            <Tooltip title={t('Browse')}>
              <IconButton
                onClick={async () => {
                  const dir = await api.pickFolder(rule.pattern || undefined)
                  if (dir) save(set(i, { pattern: tildePath(dir, system?.home) }))
                }}
              >
                <FolderOpenOutlined fontSize="small" />
              </IconButton>
            </Tooltip>
            <Typography sx={{ color: 'text.secondary' }}>→</Typography>
            <Select
              size="small"
              value={names.includes(rule.instance) ? rule.instance : ''}
              displayEmpty
              onChange={(e) => save(set(i, { instance: e.target.value }))}
              sx={{ minWidth: 200 }}
              inputProps={{ 'aria-label': t('Instance') }}
            >
              {!names.includes(rule.instance) && (
                <MenuItem value="" disabled>
                  {rule.instance || t('Instance')}
                </MenuItem>
              )}
              {names.map((n) => (
                <MenuItem key={n} value={n}>
                  {n}
                </MenuItem>
              ))}
            </Select>
            <Tooltip title={t('Delete')}>
              <IconButton onClick={() => save(rules.filter((_r, j) => j !== i))}>
                <DeleteOutlineRounded fontSize="small" />
              </IconButton>
            </Tooltip>
          </Stack>
        ))}
        <Box>
          <Button
            startIcon={<AddRounded />}
            disabled={names.length === 0}
            onClick={() => setRules([...rules, { pattern: '', instance: managed[0]?.name ?? names[0] }])}
          >
            {t('Add rule')}
          </Button>
        </Box>
      </Stack>
    </Card>
  )
}

/** Where each instance starts, when it is opened without choosing a folder. */
function StartFolders(): ReactNode {
  const { settings, updateSettings, active, system } = useStore()
  const setFolder = (name: string, dir: string | null): void => {
    const next = { ...settings.instanceFolders }
    if (dir) next[name] = dir
    else delete next[name]
    void updateSettings({ instanceFolders: next })
  }
  const fallback = settings.defaultCwd || system?.home || ''
  return (
    <Card title={t('Start folder of each instance')} description={t('Where “Open in terminal” starts each instance. Without one of its own, an instance starts in the folder of Settings → Opening instances.')}>
      {active.map((i) => {
        const own = settings.instanceFolders[i.name]
        return (
          <Stack key={i.name} direction="row" spacing={2} sx={{ alignItems: 'center', py: 0.75, borderBottom: 1, borderColor: 'divider', '&:last-of-type': { borderBottom: 0 } }}>
            <Typography variant="body2" sx={{ width: 170, flexShrink: 0, fontWeight: 500 }} noWrap>
              {i.name}
            </Typography>
            <Typography variant="body2" sx={{ flex: 1, minWidth: 0, color: own ? 'text.primary' : 'text.disabled' }} noWrap>
              <bdi dir="ltr">{tildePath(own || fallback, system?.home)}</bdi>
            </Typography>
            <Button
              size="small"
              sx={{ flexShrink: 0 }}
              onClick={async () => {
                const dir = await api.pickFolder(own || fallback || undefined)
                if (dir) setFolder(i.name, dir)
              }}
            >
              {t('Browse')}
            </Button>
            <Button size="small" sx={{ flexShrink: 0, visibility: own ? 'visible' : 'hidden' }} onClick={() => setFolder(i.name, null)}>
              {t('Reset')}
            </Button>
          </Stack>
        )
      })}
    </Card>
  )
}

function RecentFoldersCard(): ReactNode {
  const { notify } = useStore()
  const [count, setCount] = useState<number | null>(null)
  useEffect(() => {
    let alive = true
    void api.getRecentFolders().then((list) => alive && setCount(list.length))
    return () => {
      alive = false
    }
  }, [])
  return (
    <Card title={t('Recent folders')} description={t('The folders you opened instances in from the app, offered again when you open one with options. They stay on this computer.')}>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
        <Typography variant="body2" sx={{ flex: 1, color: 'text.secondary' }}>
          {count === null ? '' : tn(count, '{n} folder', '{n} folders')}
        </Typography>
        <Button
          disabled={!count}
          onClick={() =>
            void api.clearRecentFolders().then(() => {
              setCount(0)
              notify(t('Cleared the recent folders'), 'success')
            })
          }
        >
          {t('Clear')}
        </Button>
      </Stack>
    </Card>
  )
}

export function ProjectsTab(): ReactNode {
  return (
    <>
      <FolderRules />
      <StartFolders />
      <RecentFoldersCard />
    </>
  )
}
