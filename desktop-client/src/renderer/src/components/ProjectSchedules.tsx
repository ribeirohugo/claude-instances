import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded'
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded'
import ScheduleRounded from '@mui/icons-material/ScheduleRounded'
import { Box, Button, IconButton, Stack, Tooltip, Typography } from '@mui/material'
import { useState, type ReactNode } from 'react'
import { commandFor } from '../../../shared/names'
import type { ScheduleWhen } from '../../../shared/schedule'
import type { ProjectInfo, ProjectSchedule } from '../../../shared/types'
import { dayTime, relativeTime, untilTime } from '../format'
import { msg, t, tm } from '../i18n'
import { useStore } from '../store'

export const WHEN_LABELS: Record<ScheduleWhen, string> = {
  time: msg('At a set time'),
  session: msg('When the next 5-hour session starts'),
  week: msg('When the next week of the plan starts')
}

function status({ run, at, when, launch }: ProjectSchedule): string {
  if (!run) return [dayTime(at), untilTime(new Date(at).toISOString()), ...(when === 'time' ? [] : [t(WHEN_LABELS[when])]), commandFor(launch.instance)].join(' · ')
  switch (run.outcome) {
    case 'started':
      return t('Prompt started {when} with {name}', { when: relativeTime(new Date(run.at).toISOString(), true), name: commandFor(launch.instance) })
    case 'failed':
      return t('It did not start: {reason}', { reason: tm(run.error ?? '') })
    case 'missed':
      return `${dayTime(at)} · ${t('The app was not running at its time, or was offline.')}`
  }
}

function ScheduleRow({ project, schedule }: { project: ProjectInfo; schedule: ProjectSchedule }): ReactNode {
  const { changeProjects, runSchedule } = useStore()
  const [busy, setBusy] = useState(false)
  const outcome = schedule.run?.outcome
  const start = async (): Promise<void> => {
    setBusy(true)
    await runSchedule(project.id, schedule.id)
    setBusy(false)
  }
  return (
    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'flex-start', py: 0.5 }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography
          variant="body2"
          dir="auto"
          sx={{ textAlign: 'left', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', ...(outcome === 'started' && { color: 'text.disabled' }) }}
        >
          {schedule.text}
        </Typography>
        <Typography variant="caption" sx={{ color: outcome === 'failed' ? 'error.main' : outcome === 'missed' ? 'warning.main' : 'text.secondary' }}>
          {status(schedule)}
        </Typography>
      </Box>
      {outcome !== 'started' && (
        <Tooltip title={t('Start now')}>
          <span>
            <IconButton size="small" color="primary" disabled={busy || !project.exists} aria-label={t('Start now')} onClick={() => void start()}>
              <PlayArrowRounded fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      )}
      <Tooltip title={t('Delete')}>
        <IconButton size="small" aria-label={t('Delete')} onClick={() => void changeProjects({ kind: 'remove-schedule', id: project.id, schedule: schedule.id })}>
          <DeleteOutlineRounded fontSize="small" />
        </IconButton>
      </Tooltip>
    </Stack>
  )
}

/** The prompts that start on their own in a project: those that wait, then what became of the others. */
export function ProjectSchedules({ project }: { project: ProjectInfo }): ReactNode {
  const { openDialog } = useStore()
  const waiting = project.schedules.filter((s) => s.run === null).sort((a, b) => a.at - b.at)
  const ran = project.schedules.filter((s) => s.run !== null).sort((a, b) => (b.run?.at ?? 0) - (a.run?.at ?? 0))
  return (
    <Box sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <Typography variant="subtitle2">{t('Scheduled prompts')}</Typography>
        <Button size="small" startIcon={<ScheduleRounded />} disabled={!project.exists} onClick={() => openDialog({ kind: 'schedule', id: project.id })}>
          {t('Schedule a prompt…')}
        </Button>
      </Stack>
      {project.schedules.length === 0 && (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {t('None yet. An instance can start here on its own, at a set time or when your next session or week starts.')}
        </Typography>
      )}
      {[...waiting, ...ran].map((s) => (
        <ScheduleRow key={s.id} project={project} schedule={s} />
      ))}
    </Box>
  )
}
