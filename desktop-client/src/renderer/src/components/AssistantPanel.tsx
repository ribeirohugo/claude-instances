// The assistant, in a sidebar on the right. It answers about this app only, and
// changes nothing itself: what it proposes is a card the user has to click.

import AddCommentOutlined from '@mui/icons-material/AddCommentOutlined'
import ArrowUpwardRounded from '@mui/icons-material/ArrowUpwardRounded'
import AutoAwesomeRounded from '@mui/icons-material/AutoAwesomeRounded'
import CheckRounded from '@mui/icons-material/CheckRounded'
import CloseRounded from '@mui/icons-material/CloseRounded'
import StopRounded from '@mui/icons-material/StopRounded'
import { Alert, Box, Button, CircularProgress, IconButton, InputBase, MenuItem, Paper, Select, Stack, Tooltip, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { MAX_QUESTION, type AssistantMessage, type Proposal } from '../../../shared/assistant'
import { isRtl } from '../../../shared/languages'
import { commandFor, MAIN_NAME } from '../../../shared/names'
import type { CreateSource } from '../../../shared/types'
import { api } from '../api'
import { assistantInstances, describeApp, describeProposal, type ProposalView } from '../assistant'
import { cleanError } from '../format'
import { language, msg, t, tm } from '../i18n'
import { useStore } from '../store'
import { EmptyState, Mono } from './common'
import { Markdown } from './Markdown'

const STORAGE_KEY = 'assistantInstance'
const MIN_WIDTH = 300
const MAX_WIDTH = 640

const SUGGESTIONS = [
  msg('What can I do in this app?'),
  msg('Help me set up a work and a personal account'),
  msg('Is anything wrong with my setup?'),
  msg('Which settings use the network?')
]

interface Card {
  proposal: Proposal
  /** As it was when proposed: the settings it compares with may change. */
  view: ProposalView
  state: 'open' | 'busy' | 'done'
}

interface Entry {
  id: number
  role: 'user' | 'assistant' | 'error' | 'notice'
  text: string
  cards: Card[]
}

/** The conversation as the assistant gets it: errors and notices are only for the user. */
function toMessages(entries: Entry[]): AssistantMessage[] {
  return entries.flatMap((e): AssistantMessage[] => {
    if (e.role !== 'user' && e.role !== 'assistant') return []
    const proposed = e.cards.map((c) => `${[c.view.title, ...c.view.details].join('; ')} (${c.state === 'done' ? 'done by the user' : 'not done'})`)
    return [{ role: e.role, text: e.text, ...(proposed.length > 0 && { proposed }) }]
  })
}

function ProposalCard({ card, disabled, onApply }: { card: Card; disabled: boolean; onApply: () => void }): ReactNode {
  const { view, state } = card
  return (
    <Paper sx={{ border: 1, borderColor: 'divider', p: 1.25, mt: 1 }}>
      <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
        {view.title}
      </Typography>
      {view.details.map((d) => (
        <Typography key={d} variant="caption" component="div" sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}>
          {d}
        </Typography>
      ))}
      {view.command && (
        <Typography variant="caption" component="div" sx={{ color: 'text.secondary', overflowWrap: 'anywhere', mt: 0.25 }}>
          <Mono>{view.command}</Mono>
        </Typography>
      )}
      <Stack direction="row" sx={{ justifyContent: 'flex-end', mt: 0.75 }}>
        {state === 'done' ? (
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', color: 'success.main', height: 30 }}>
            <CheckRounded sx={{ fontSize: 16 }} />
            <Typography variant="caption" sx={{ fontWeight: 600 }}>
              {t('Done')}
            </Typography>
          </Stack>
        ) : (
          <Button size="small" variant="contained" disabled={disabled || state === 'busy'} onClick={onApply}>
            {view.button}
          </Button>
        )}
      </Stack>
    </Paper>
  )
}

export function AssistantPanel(): ReactNode {
  const store = useStore()
  const { active, login, settings, view, assistantOpen, setAssistantOpen, navigate } = store
  const [width, setWidth] = useState(380)
  const [chosen, setChosen] = useState(() => localStorage.getItem(STORAGE_KEY) ?? '')
  const [entries, setEntries] = useState<Entry[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  /** The answer so far. */
  const [partial, setPartial] = useState('')
  const nextId = useRef(1)
  /** Raised by "New conversation": an answer to the old one is dropped. */
  const conversation = useRef(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const names = assistantInstances(active, login)
  const instance = names.includes(chosen) ? chosen : (names[0] ?? '')

  useEffect(() => api.onAssistantText(setPartial), [])
  useEffect(() => {
    if (assistantOpen) inputRef.current?.focus()
  }, [assistantOpen])
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [entries.length, partial, busy, assistantOpen])

  // Closed, it keeps the conversation until the app quits.
  if (!assistantOpen) return null

  const entry = (role: Entry['role'], text: string, cards: Card[] = []): Entry => ({ id: nextId.current++, role, text, cards })

  const ask = async (question: string): Promise<void> => {
    const text = question.trim()
    if (!text || busy || !instance) return
    const current = conversation.current
    const asked = [...entries, entry('user', text)]
    setEntries(asked)
    setDraft('')
    setPartial('')
    setBusy(true)
    const page = [view.page, 'name' in view ? view.name : '', 'tab' in view ? view.tab : ''].filter(Boolean).join('/')
    let answer: Entry
    try {
      const reply = await api.askAssistant({ instance, messages: toMessages(asked), state: JSON.stringify(describeApp({ ...store, page })) })
      if (reply.outcome === 'done') {
        const cards = reply.proposals.map((p): Card => ({ proposal: p, view: describeProposal(p, settings), state: 'open' }))
        answer = entry('assistant', reply.text, cards)
      } else if (reply.outcome === 'stopped') answer = entry('notice', t('Stopped'))
      else answer = entry('error', tm(reply.reason))
    } catch (err) {
      answer = entry('error', cleanError(err))
    }
    setBusy(false)
    setPartial('')
    if (conversation.current === current) setEntries((e) => [...e, answer])
  }

  const restart = (): void => {
    conversation.current++
    if (busy) void api.stopAssistant()
    setEntries([])
    setPartial('')
    inputRef.current?.focus()
  }

  /**
   * Goes through the same functions as the app's own buttons, confirmations
   * included. False when it was not done, so it can be clicked again.
   */
  const apply = async (p: Proposal): Promise<boolean> => {
    switch (p.kind) {
      case 'settings':
        await store.updateSettings(p.set)
        return true
      case 'open':
        if (p.page === 'instance') navigate({ page: 'instance', name: p.name, tab: p.tab })
        else navigate({ page: p.page })
        return true
      case 'create': {
        const source: CreateSource = !p.from ? { kind: 'empty' } : p.from === MAIN_NAME ? { kind: 'main' } : { kind: 'instance', name: p.from }
        return store.create({ name: p.name, source, badge: true, share: true }, false)
      }
      case 'rename':
        return store.rename(p.name, p.to)
      case 'share':
        return store.setShare(p.name, p.on)
      case 'start':
        await store.start(p.name)
        return true
      case 'remove':
        store.openDialog({ kind: 'delete', names: p.names })
        return false
      case 'action':
        return store.runAction(p.name, p.action)
    }
  }

  const onApply = async (id: number, index: number, p: Proposal): Promise<void> => {
    const set = (state: Card['state']): void =>
      setEntries((list) => list.map((e) => (e.id === id ? { ...e, cards: e.cards.map((c, i) => (i === index ? { ...c, state } : c)) } : e)))
    set('busy')
    try {
      set((await apply(p)) ? 'done' : 'open')
    } catch (err) {
      store.notify(cleanError(err), 'error')
      set('open')
    }
  }

  const startResize = (e: ReactMouseEvent): void => {
    e.preventDefault()
    const startX = e.clientX
    const startW = width
    // Mirrored, the panel is on the left and grows to the right.
    const side = isRtl(language()) ? -1 : 1
    const move = (ev: MouseEvent): void =>
      setWidth(Math.max(Math.min(startW + side * (startX - ev.clientX), MAX_WIDTH, window.innerWidth - 560), MIN_WIDTH))
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  return (
    <Box
      component="aside"
      aria-label={t('AI assistant')}
      sx={{
        width,
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        bgcolor: 'shell.sidebar',
        borderLeft: 1,
        borderColor: 'divider',
        position: 'relative'
      }}
    >
      <Box onMouseDown={startResize} sx={{ position: 'absolute', top: 0, bottom: 0, left: -3, width: 6, cursor: 'ew-resize', zIndex: 1 }} />

      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', pl: 1.75, pr: 1, height: 44, borderBottom: 1, borderColor: 'divider', flexShrink: 0 }}>
        <AutoAwesomeRounded sx={{ fontSize: 17, color: 'primary.main' }} />
        <Typography variant="subtitle2" sx={{ flex: 1, pl: 0.5 }}>
          {t('Assistant')}
        </Typography>
        <Tooltip title={t('New conversation')}>
          <span>
            <IconButton size="small" onClick={restart} disabled={entries.length === 0} aria-label={t('New conversation')}>
              <AddCommentOutlined sx={{ fontSize: 17 }} />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={t('Close')}>
          <IconButton size="small" onClick={() => setAssistantOpen(false)} aria-label={t('Close the assistant')}>
            <CloseRounded sx={{ fontSize: 18 }} />
          </IconButton>
        </Tooltip>
      </Stack>

      <Box ref={scrollRef} sx={{ flex: 1, minHeight: 0, overflow: 'auto', px: 1.75, py: 1.5 }}>
        {entries.length === 0 && store.instances !== null && !instance && (
          <EmptyState
            icon={<AutoAwesomeRounded />}
            title={t('Needs a login')}
            action={
              <Button variant="contained" onClick={() => navigate({ page: 'instances' })}>
                {t('Go to Instances')}
              </Button>
            }
          >
            {t('The assistant answers with the login of one of your instances, and none is logged in. Log in to one first.')}
          </EmptyState>
        )}
        {entries.length === 0 && instance && (
          <Stack spacing={1.25}>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {t('Ask about this app, its settings and your instances. It can suggest changes, and nothing changes until you click.')}
            </Typography>
            {SUGGESTIONS.map((s) => (
              <Button
                key={s}
                variant="outlined"
                size="small"
                disabled={busy}
                onClick={() => void ask(t(s))}
                sx={{ justifyContent: 'flex-start', textAlign: 'left', fontWeight: 500, borderColor: 'divider', color: 'text.primary' }}
              >
                {t(s)}
              </Button>
            ))}
          </Stack>
        )}

        {entries.map((e) => {
          switch (e.role) {
            case 'user':
              return (
                <Box
                  key={e.id}
                  sx={{
                    ml: 4,
                    mb: 2,
                    px: 1.5,
                    py: 1,
                    borderRadius: 1.5,
                    bgcolor: (t) => alpha(t.palette.primary.main, 0.12),
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                    typography: 'body2'
                  }}
                >
                  {e.text}
                </Box>
              )
            case 'error':
              return (
                <Alert key={e.id} severity="error" sx={{ mb: 2, overflowWrap: 'anywhere' }}>
                  {e.text}
                </Alert>
              )
            case 'notice':
              return (
                <Typography key={e.id} variant="caption" component="div" sx={{ color: 'text.disabled', mb: 2 }}>
                  {e.text}
                </Typography>
              )
            case 'assistant':
              return (
                <Box key={e.id} sx={{ mb: 2 }}>
                  <Markdown text={e.text} />
                  {e.cards.map((c, i) => (
                    <ProposalCard key={i} card={c} disabled={busy} onApply={() => void onApply(e.id, i, c.proposal)} />
                  ))}
                </Box>
              )
          }
        })}

        {busy && entries.length > 0 && (
          <Box sx={{ mb: 2 }}>
            {partial ? (
              <Markdown text={partial} />
            ) : (
              <Stack direction="row" spacing={1} role="status" sx={{ alignItems: 'center', color: 'text.secondary' }}>
                <CircularProgress size={13} color="inherit" />
                <Typography variant="body2">{t('Thinking…')}</Typography>
              </Stack>
            )}
          </Box>
        )}
      </Box>

      <Box sx={{ flexShrink: 0, p: 1.25, borderTop: 1, borderColor: 'divider' }}>
        <Stack
          direction="row"
          sx={{
            alignItems: 'flex-end',
            border: 1,
            borderColor: 'divider',
            borderRadius: 1.5,
            bgcolor: 'background.paper',
            pl: 1.25,
            pr: 0.5,
            py: 0.5,
            '&:focus-within': { borderColor: 'primary.main' }
          }}
        >
          <InputBase
            inputRef={inputRef}
            multiline
            maxRows={6}
            fullWidth
            value={draft}
            disabled={!instance}
            placeholder={t('Ask about Claude Instances')}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // While composing (e.g. Japanese input), Enter picks a word.
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void ask(draft)
              }
            }}
            slotProps={{ input: { 'aria-label': t('Message to the assistant'), maxLength: MAX_QUESTION } }}
            sx={{ fontSize: 13, py: 0.5 }}
          />
          {busy ? (
            <Tooltip title={t('Stop')}>
              <IconButton size="small" onClick={() => void api.stopAssistant()} aria-label={t('Stop')}>
                <StopRounded fontSize="small" />
              </IconButton>
            </Tooltip>
          ) : (
            <IconButton size="small" color="primary" disabled={!draft.trim() || !instance} onClick={() => void ask(draft)} aria-label={t('Send')}>
              <ArrowUpwardRounded fontSize="small" />
            </IconButton>
          )}
        </Stack>
        {instance && (
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', mt: 0.75, color: 'text.secondary' }}>
            <Typography variant="caption">{t('Uses the plan of')}</Typography>
            <Select
              variant="standard"
              disableUnderline
              value={instance}
              disabled={busy}
              onChange={(e) => {
                setChosen(e.target.value)
                localStorage.setItem(STORAGE_KEY, e.target.value)
              }}
              aria-label={t('Instance that answers')}
              sx={{ fontSize: 12, fontWeight: 600 }}
            >
              {names.map((n) => (
                <MenuItem key={n} value={n} dense>
                  {commandFor(n)}
                </MenuItem>
              ))}
            </Select>
            <Box sx={{ flex: 1 }} />
            <Tooltip title={t("Your messages, the app's settings, and the names, login state and plan usage of your instances go to Anthropic. Emails, logins, config files and sessions do not. The app does not save the conversation.")}>
              <Typography variant="caption" tabIndex={0} sx={{ textDecoration: 'underline dotted', cursor: 'help' }}>
                {t('What is sent?')}
              </Typography>
            </Tooltip>
          </Stack>
        )}
      </Box>
    </Box>
  )
}
