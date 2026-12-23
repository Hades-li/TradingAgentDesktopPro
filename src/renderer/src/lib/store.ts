/**
 * The window's one store: the open session and its turns, the session list, and the page shown.
 * Small enough that a reactive object does what a state library would.
 */

import { reactive } from 'vue'
import type { Mode, SessionSummary } from '@shared/protocol'
import { apply, type TurnView } from './transcript'

export type Page = 'analysis' | 'markets' | 'settings'

export const store = reactive({
  page: 'markets' as Page,
  sessionId: null as string | null,
  turns: [] as TurnView[],
  sessions: [] as SessionSummary[],
  busy: false,
  mode: 'auto' as Mode,
  error: null as string | null,
  /** What to put in the input (an instrument picked on the markets page), and the id of the skill to pick with it. */
  draft: null as { text: string; skill: string } | null,
  /** Whether a model is set up; null until known. A first install has none until the settings page saves one. */
  configured: null as boolean | null
})

export async function refreshConfigured(): Promise<void> {
  const view = await window.api.settings.get().catch(() => null)
  store.configured = view ? Boolean(view.provider && view.model) : null
}

let listening = false

export function listen(): void {
  if (listening) return
  listening = true
  window.api.engine.onEvent((envelope) => {
    if (store.sessionId && envelope.session !== store.sessionId) return
    apply(store.turns, envelope)
  })
  window.api.engine.onIdle(() => {
    store.busy = false
    void refreshSessions()
  })
  window.api.engine.onNotice((text) => {
    store.error = text
  })
}

export async function refreshSessions(): Promise<void> {
  store.sessions = await window.api.engine.sessions().catch(() => store.sessions)
}

export function newChat(): void {
  if (store.busy) return
  store.sessionId = null
  store.turns = []
  store.error = null
  store.page = 'analysis'
}

export async function openSession(id: string): Promise<void> {
  if (store.busy) return
  store.error = null
  try {
    const opened = await window.api.engine.open(id)
    const turns: TurnView[] = []
    for (const envelope of opened.events) apply(turns, envelope)
    for (const turn of turns) if (turn.status === 'running') turn.status = 'cancelled'
    store.sessionId = opened.id
    store.turns = turns
    store.page = 'analysis'
  } catch (error) {
    store.error = message(error)
  }
}

export async function ask(question: string, mode: Mode = store.mode): Promise<void> {
  const text = question.trim()
  if (!text || store.busy) return
  store.error = null
  store.busy = true
  try {
    if (!store.sessionId) {
      const opened = await window.api.engine.newSession()
      store.sessionId = opened.id
      store.turns = []
    }
    await window.api.engine.ask(text, mode)
  } catch (error) {
    store.busy = false
    store.error = message(error)
  }
}

export function cancel(): void {
  void window.api.engine.cancel()
}

export function message(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  return text.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}
