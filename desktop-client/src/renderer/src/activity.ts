// Texts about what the open sessions of an instance are doing.

import type { LiveSession, SessionState } from '../../shared/types'
import { t } from './i18n'

/** What a session waits for, in a sentence. */
export function waitingText(waitingFor: string | null): string {
  return waitingFor === 'permission prompt' || waitingFor === 'sandbox request' ? t('It asks for your permission.') : t('It is waiting for your answer.')
}

export function stateLabel(state: SessionState): string {
  return state === 'waiting' ? t('Needs you') : state === 'working' ? t('Working') : t('Idle')
}

/** What matters most among the sessions of an instance, and how many are in that state. */
export function summary(sessions: readonly LiveSession[]): { state: SessionState; count: number } {
  for (const state of ['waiting', 'working'] as const) {
    const count = sessions.filter((s) => s.state === state).length
    if (count > 0) return { state, count }
  }
  return { state: 'idle', count: sessions.length }
}
