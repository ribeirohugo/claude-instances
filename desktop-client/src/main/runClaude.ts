// Runs claude in the background for a check, and collects what it prints.

import { spawn } from 'node:child_process'
import { isWindows } from './paths'

export interface ClaudeResult {
  /** null when claude could not be started at all. */
  code: number | null
  stdout: string
}

/** On Windows, `claude` may only be reachable through cmd (e.g. an npm .cmd shim). */
let useCmd = false

function spawnClaude(viaCmd: boolean, args: string[], env: NodeJS.ProcessEnv): Promise<ClaudeResult> {
  const [program, argv] = viaCmd ? ['cmd.exe', ['/d', '/c', 'claude', ...args]] : ['claude', args]
  return new Promise((resolve) => {
    let out = ''
    let done = false
    const finish = (code: number | null): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve({ code, stdout: out })
    }
    const child = spawn(program, argv, { env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    const timer = setTimeout(() => child.kill(), 20_000)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (c: string) => (out += c))
    child.on('error', () => finish(null))
    child.on('close', (code) => finish(code ?? -1))
  })
}

/** Runs claude. `isAnswer` tells its output from cmd's "not recognized". */
export async function runClaude(args: string[], env: NodeJS.ProcessEnv, isAnswer: (stdout: string) => boolean): Promise<ClaudeResult> {
  if (!useCmd) {
    const r = await spawnClaude(false, args, env)
    if (r.code !== null || !isWindows) return r
  }
  const r = await spawnClaude(true, args, env)
  if (r.code !== null && isAnswer(r.stdout)) useCmd = true
  return r
}
