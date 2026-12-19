// The bottom terminal panel: every claude-instances command the app runs, with
// its output, and a prompt to run any claude-instances command directly.

import CloseRounded from '@mui/icons-material/CloseRounded'
import DeleteSweepOutlined from '@mui/icons-material/DeleteSweepOutlined'
import TerminalRounded from '@mui/icons-material/TerminalRounded'
import { Box, CircularProgress, IconButton, Stack, Tooltip, Typography } from '@mui/material'
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import type { CliRun } from '../../../shared/types'
import { clockTime, commandLine } from '../format'
import { rich, t } from '../i18n'
import { useStore } from '../store'
import { MONO } from '../theme'

function RunView({ run }: { run: CliRun }): ReactNode {
  const ok = run.exitCode === 0
  const done = run.finishedAt !== null
  return (
    <Box sx={{ mb: 1.25, opacity: run.quiet ? 0.6 : 1 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Box component="span" sx={{ color: '#7aa2ff', userSelect: 'none' }}>
          ❯
        </Box>
        <Box component="span" sx={{ color: '#e6e8ee', fontWeight: 600, flex: 1, wordBreak: 'break-all' }}>
          {run.display ?? commandLine(run.args)}
        </Box>
        {!done ? (
          <CircularProgress size={11} sx={{ color: '#9aa1b1' }} />
        ) : (
          <Box component="span" sx={{ color: ok ? '#3ecf8e' : '#ff6b6b', fontSize: 11, userSelect: 'none' }}>
            {ok ? '✓' : `exit ${run.exitCode}`}
          </Box>
        )}
        <Box component="span" sx={{ color: '#6b7280', fontSize: 11, userSelect: 'none', minWidth: 64, textAlign: 'right' }}>
          {clockTime(run.startedAt)}
        </Box>
      </Stack>
      {run.stdout && (
        <Box component="pre" sx={{ m: 0, pl: 2.25, color: '#c9cdd6', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {run.stdout.replace(/\s+$/, '')}
        </Box>
      )}
      {run.stderr && (
        <Box component="pre" sx={{ m: 0, pl: 2.25, color: '#ff8a8a', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {run.stderr.replace(/\s+$/, '')}
        </Box>
      )}
    </Box>
  )
}

export function ConsolePanel(): ReactNode {
  const { runs, settings, setConsoleOpen, clearRuns, exec } = useStore()
  const [height, setHeight] = useState(300)
  const [line, setLine] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [histPos, setHistPos] = useState(-1)
  const [busy, setBusy] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const visible = runs.filter((r) => settings.showBackground || !r.quiet)

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [visible.length, runs])

  useEffect(() => inputRef.current?.focus(), [])

  const startResize = (e: ReactMouseEvent): void => {
    e.preventDefault()
    const startY = e.clientY
    const startH = height
    const move = (ev: MouseEvent): void => setHeight(Math.min(Math.max(startH + startY - ev.clientY, 140), window.innerHeight - 220))
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  const submit = async (): Promise<void> => {
    const text = line.trim()
    if (!text || busy) return
    if (text === 'clear' || text === 'cls') {
      clearRuns()
      setLine('')
      return
    }
    setHistory((h) => [...h.filter((x) => x !== text), text])
    setHistPos(-1)
    setLine('')
    setBusy(true)
    try {
      await exec(text)
    } finally {
      setBusy(false)
      inputRef.current?.focus()
    }
  }

  return (
    <Box sx={{ height, flexShrink: 0, display: 'flex', flexDirection: 'column', bgcolor: 'shell.console', borderTop: 1, borderColor: 'divider', position: 'relative' }}>
      <Box onMouseDown={startResize} sx={{ position: 'absolute', top: -3, left: 0, right: 0, height: 6, cursor: 'ns-resize', zIndex: 1 }} />
      <Stack direction="row" sx={{ alignItems: 'center', px: 1.5, height: 34, borderBottom: '1px solid rgba(255,255,255,0.07)', color: '#c9cdd6' }}>
        <TerminalRounded sx={{ fontSize: 16, mr: 1 }} />
        <Typography sx={{ fontSize: 12.5, fontWeight: 600, flex: 1 }}>
          {t('Terminal')}{' '}
          <Box component="span" sx={{ color: '#6b7280', fontWeight: 400 }}>
            · {t('commands run through claude-instances')}
          </Box>
        </Typography>
        <Tooltip title={t('Clear')}>
          <IconButton size="small" onClick={clearRuns} sx={{ color: 'inherit' }}>
            <DeleteSweepOutlined sx={{ fontSize: 17 }} />
          </IconButton>
        </Tooltip>
        <Tooltip title={t('Close')}>
          <IconButton size="small" onClick={() => setConsoleOpen(false)} sx={{ color: 'inherit' }}>
            <CloseRounded sx={{ fontSize: 17 }} />
          </IconButton>
        </Tooltip>
      </Stack>

      <Box
        ref={scrollRef}
        dir="ltr"
        onClick={() => window.getSelection()?.isCollapsed && inputRef.current?.focus()}
        sx={{ flex: 1, overflow: 'auto', px: 1.75, py: 1.25, fontFamily: MONO, fontSize: 12.5, lineHeight: 1.55, color: 'shell.consoleText' }}
      >
        {visible.length === 0 && (
          <Box dir="auto" sx={{ color: '#6b7280' }}>
            {rich('Commands the app runs appear here. Type any claude-instances command below, e.g. {first}, {second} or {third}.', {
              first: <b>ls -a</b>,
              second: <b>inspect work</b>,
              third: <b>help</b>
            })}
          </Box>
        )}
        {visible.map((r) => (
          <RunView key={r.id} run={r} />
        ))}
      </Box>

      <Stack
        direction="row"
        dir="ltr"
        sx={{ alignItems: 'center', px: 1.75, height: 38, borderTop: '1px solid rgba(255,255,255,0.07)', fontFamily: MONO, fontSize: 12.5 }}
      >
        <Box component="span" sx={{ color: '#7aa2ff', mr: 1, userSelect: 'none', whiteSpace: 'nowrap' }}>
          claude-instances ❯
        </Box>
        <Box
          component="input"
          ref={inputRef}
          value={line}
          disabled={busy}
          spellCheck={false}
          placeholder={busy ? t('running…') : 'ls -a'}
          onChange={(e: ChangeEvent<HTMLInputElement>) => setLine(e.target.value)}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter') void submit()
            else if (e.key === 'ArrowUp' && history.length) {
              e.preventDefault()
              const p = histPos < 0 ? history.length - 1 : Math.max(histPos - 1, 0)
              setHistPos(p)
              setLine(history[p])
            } else if (e.key === 'ArrowDown' && histPos >= 0) {
              e.preventDefault()
              const p = histPos + 1
              if (p >= history.length) {
                setHistPos(-1)
                setLine('')
              } else {
                setHistPos(p)
                setLine(history[p])
              }
            } else if (e.key === 'l' && e.ctrlKey) {
              e.preventDefault()
              clearRuns()
            }
          }}
          sx={{ flex: 1, bgcolor: 'transparent', border: 0, outline: 0, color: '#e6e8ee', font: 'inherit', p: 0, '&::placeholder': { color: '#4b5263' } }}
        />
      </Stack>
    </Box>
  )
}
