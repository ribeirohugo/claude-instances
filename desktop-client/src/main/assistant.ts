// Runs the assistant of the sidebar: one Claude Code process for each question,
// with the login of the instance the user chose. See src/shared/assistant.ts
// for what keeps it to its job.

import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ASSISTANT_ARGS,
  ASSISTANT_PROMPT_FILE,
  assistantCommand,
  MAX_QUESTION,
  splitReply,
  type AssistantMessage,
  type AssistantReply
} from '../shared/assistant'
import { isInstanceOrMain } from '../shared/names'
import { claudeInvocation } from './actions'
import { questionPrompt, systemPrompt } from './assistantPrompt'
import { readProposals, type ProposalContext } from './assistantProposals'
import type { Cli } from './cli'
import { keepLastUsed } from './lastUsed'
import { claudePath, instanceEnv } from './paths'

const TIMEOUT_MS = 2 * 60 * 1000
/** Earlier messages sent along with a question. */
const MAX_HISTORY = 20
/** Answers are short; this only bounds what is sent back with the next question. */
const MAX_ANSWER = 8000
const MAX_STATE = 60_000

/** Checks a request of the UI. Throws when it is not one. */
export function readRequest(input: unknown): { instance: string; messages: AssistantMessage[]; state: unknown } {
  const r = (input ?? {}) as Record<string, unknown>
  if (typeof r.instance !== 'string' || !isInstanceOrMain(r.instance)) throw new Error('The assistant needs an instance')
  const messages = (Array.isArray(r.messages) ? r.messages : []).slice(-(MAX_HISTORY + 1)).map((m: Partial<AssistantMessage>): AssistantMessage => {
    if ((m?.role !== 'user' && m?.role !== 'assistant') || typeof m.text !== 'string') throw new Error('Invalid message')
    const proposed = Array.isArray(m.proposed) ? m.proposed.filter((p) => typeof p === 'string') : []
    return { role: m.role, text: m.text.slice(0, MAX_ANSWER), ...(proposed.length > 0 && { proposed }) }
  })
  const last = messages[messages.length - 1]
  if (last?.role !== 'user' || !last.text.trim()) throw new Error('Nothing to ask')
  if (last.text.length > MAX_QUESTION) throw new Error(`The message is too long (at most ${MAX_QUESTION} characters)`)
  if (typeof r.state !== 'string' || r.state.length > MAX_STATE) throw new Error('Invalid app state')
  return { instance: r.instance, messages, state: JSON.parse(r.state) }
}

/** Reads the events Claude Code prints, one JSON object a line. */
export class ReplyReader {
  private buffer = ''
  private streamed = ''
  private result: string | null = null
  error: string | null = null

  constructor(private readonly onText: (text: string) => void) {}

  /** Everything it wrote, proposals included. */
  get raw(): string {
    return this.result ?? this.streamed
  }

  get finished(): boolean {
    return this.result !== null
  }

  push(chunk: string): void {
    this.buffer += chunk
    const lines = this.buffer.split('\n')
    this.buffer = lines.pop() ?? ''
    for (const line of lines) this.line(line)
  }

  /** The program ended: what is left is a line too. */
  end(): void {
    this.line(this.buffer)
    this.buffer = ''
  }

  private line(line: string): void {
    let j: Record<string, unknown>
    try {
      j = JSON.parse(line)
    } catch {
      return
    }
    if (j?.type === 'system' && j.subtype === 'init') {
      // Never expected: it means this Claude Code did not honour the arguments.
      const count = (v: unknown): number => (Array.isArray(v) ? v.length : 1)
      if (count(j.tools) > 0 || count(j.mcp_servers) > 0) {
        this.error = 'This version of Claude Code did not turn off its tools, so the assistant was stopped. Update Claude Code and try again.'
      }
    } else if (j?.type === 'stream_event') {
      const event = j.event as { type?: string; delta?: { type?: string; text?: string } } | undefined
      if (event?.type === 'content_block_delta' && event.delta?.type === 'text_delta' && typeof event.delta.text === 'string') {
        this.streamed += event.delta.text
        this.onText(splitReply(this.streamed).text)
      }
    } else if (j?.type === 'result') {
      const text = typeof j.result === 'string' ? j.result : ''
      if (j.is_error === true || j.subtype !== 'success') this.error ??= text || 'Claude Code could not answer.'
      else this.result = text
    }
  }
}

/** Ends a program. On Windows an npm install runs under cmd.exe, which would leave it running. */
function kill(child: ChildProcess, program: string): void {
  if (program === 'cmd.exe' && child.pid) {
    spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true }).on('error', () => child.kill())
  } else child.kill()
}

export class Assistant {
  private cancel: (() => void) | null = null

  constructor(
    private readonly options: {
      cli: Cli
      /** A folder of its own, so no project's files are around it. */
      dir: string
      context: () => ProposalContext
      onText: (text: string) => void
    }
  ) {}

  stop(): void {
    this.cancel?.()
  }

  async ask(input: unknown): Promise<AssistantReply> {
    const { instance, messages, state } = readRequest(input)
    if (this.cancel) throw new Error('The assistant is still answering')
    const how = claudeInvocation(claudePath(), ASSISTANT_ARGS)
    if (!how) return { outcome: 'failed', reason: 'Claude Code (claude) was not found on PATH' }

    let stopped = false
    this.cancel = () => (stopped = true)
    try {
      mkdirSync(this.options.dir, { recursive: true })
      writeFileSync(join(this.options.dir, ASSISTANT_PROMPT_FILE), systemPrompt(), 'utf8')

      const reader = new ReplyReader((text) => {
        if (!stopped && !reader.error) this.options.onText(text)
      })
      const { code, stderr } = await keepLastUsed(
        instance,
        () =>
          new Promise<{ code: number; stderr: string }>((resolve) => {
            if (stopped) return resolve({ code: -1, stderr: '' })
            let err = ''
            const child = spawn(how.program, how.args, { cwd: this.options.dir, env: instanceEnv(instance), windowsHide: true })
            this.cancel = () => {
              stopped = true
              kill(child, how.program)
            }
            const timer = setTimeout(() => {
              reader.error ??= 'The answer took too long.'
              kill(child, how.program)
            }, TIMEOUT_MS)
            const done = (exit: number): void => {
              clearTimeout(timer)
              resolve({ code: exit, stderr: err })
            }
            child.stdout.setEncoding('utf8')
            child.stderr.setEncoding('utf8')
            child.stdout.on('data', (chunk: string) => {
              const before = reader.error
              reader.push(chunk)
              if (reader.error && !before) kill(child, how.program)
            })
            child.stderr.on('data', (chunk: string) => (err += chunk))
            child.on('error', (e) => {
              err += e.message
              done(-1)
            })
            child.on('close', (exit) => done(exit ?? -1))
            child.stdin.on('error', () => undefined)
            child.stdin.end(questionPrompt(messages, state))
          })
      )
      reader.end()

      // The terminal panel shows what ran, not the conversation.
      const note = (text: string, error = ''): void => void this.options.cli.note([], text, error, error ? code || 1 : 0, assistantCommand(instance))
      if (stopped) {
        note('Assistant: stopped.\n')
        return { outcome: 'stopped' }
      }
      if (reader.error || !reader.finished) {
        const reason = reader.error ?? (stderr.trim().split(/\r?\n/)[0] || `Claude Code exited with code ${code}`)
        note('', `${reason}\n`)
        return { outcome: 'failed', reason }
      }
      note('Assistant: answered in the sidebar.\n')
      const { text, blocks } = splitReply(reader.raw)
      const { proposals, rejected } = readProposals(blocks, this.options.context())
      const dropped = rejected > 0 ? 'A suggestion was left out, because it is not something the app can do.' : ''
      return { outcome: 'done', text: [text, dropped].filter(Boolean).join('\n\n'), proposals }
    } finally {
      this.cancel = null
    }
  }
}
