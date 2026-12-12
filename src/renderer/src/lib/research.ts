/**
 * Tauric's official research as the window follows it: the report open in the reader, a run being
 * written, and a translation streaming in. Kept here so leaving the markets page loses none of it.
 */

import { reactive } from 'vue'
import type { ResearchKind, ResearchReport, Stance, TauricCredits } from '@shared/protocol'
import { message } from './store'

export const STANCE_LABELS: Record<Stance, string> = {
  positive: '看多',
  neutral: '中性',
  negative: '看空'
}

export const research = reactive({
  /** The report shown in the reader. */
  open: null as ResearchReport | null,
  /** Show the translation instead of the English text. */
  chinese: false,
  loading: false,
  error: '',
  credits: null as TauricCredits | null,
  run: null as null | {
    symbol: string
    name: string
    step: number
    total: number
    phase: 'gathering' | 'writing'
    text: string
    stopping: boolean
  },
  /** The report (`symbol-kind`) being translated, and its text so far. */
  translating: null as null | { id: string; text: string }
})

let listening = false

/** A US symbol as Tauric spells it (BRK-B is BRK.B), the way the main process keys reports. */
export function tauricSymbol(symbol: string): string {
  return symbol.trim().toUpperCase().replaceAll('-', '.')
}

function idOf(symbol: string, kind: ResearchKind): string {
  return `${tauricSymbol(symbol)}-${kind}`
}

export function listenResearch(): void {
  if (listening) return
  listening = true
  void window.api.research.busy().then((busy) => {
    if (!busy) research.run = null
  })
  window.api.research.onEvent((event) => {
    const run = research.run
    if (event.type === 'progress' && run) {
      run.step = event.step
      run.total = event.total
    } else if ((event.type === 'writing' || event.type === 'thinking') && run) {
      run.phase = 'writing'
    } else if (event.type === 'text' && run) {
      run.phase = 'writing'
      run.text += event.delta
      if (research.open?.kind === 'run' && research.open.symbol === run.symbol && !research.open.complete)
        research.open.report = run.text
    } else if (event.type === 'stance') {
      if (research.open?.kind === 'run') research.open.stance = event.stance
    } else if (event.type === 'done') {
      research.run = null
      if (event.report) {
        if (!research.open || (research.open.kind === 'run' && research.open.symbol === event.report.symbol))
          research.open = event.report
      }
      if (!event.complete)
        research.error =
          event.reason === 'cancelled' ? '已停止生成' : event.message || `研报没有完成（${event.reason ?? '未知原因'}）`
      void refreshCredits()
    }
  })
  window.api.research.onTranslation((event) => {
    const id = idOf(event.symbol, event.kind)
    if (research.translating?.id !== id) return
    if (event.delta) research.translating.text += event.delta
    if (event.done) {
      if (research.open && idOf(research.open.symbol, research.open.kind) === id)
        research.open.translated = research.translating.text
      research.translating = null
    }
    if (event.error) {
      research.translating = null
      research.error = `翻译失败：${event.error}`
    }
  })
}

export async function refreshCredits(): Promise<void> {
  research.credits = await window.api.research.credits().catch(() => research.credits)
}

/** Open the shared daily report for a US symbol (one data credit). */
export async function openShared(symbol: string, name: string): Promise<void> {
  research.error = ''
  research.loading = true
  try {
    research.open = await window.api.research.shared(symbol, name)
    research.chinese = Boolean(research.open.translated)
  } catch (error) {
    research.error = message(error)
  } finally {
    research.loading = false
    void refreshCredits()
  }
}

/** Open a kept report without asking Tauric again. */
export async function openSaved(symbol: string, kind: ResearchKind): Promise<boolean> {
  const saved = await window.api.research.saved(symbol, kind)
  if (!saved) return false
  research.error = ''
  research.open = saved
  research.chinese = Boolean(saved.translated)
  return true
}

/** Start writing a fresh report (thousands of AI credits). */
export async function startRun(symbol: string, name: string): Promise<void> {
  if (research.run) return
  research.error = ''
  research.run = { symbol: tauricSymbol(symbol), name, step: 0, total: 0, phase: 'gathering', text: '', stopping: false }
  research.open = {
    symbol: tauricSymbol(symbol),
    name,
    kind: 'run',
    stance: null,
    report: '',
    generatedAt: null,
    dataSession: null,
    complete: false
  }
  research.chinese = false
  try {
    await window.api.research.start(symbol, name)
  } catch (error) {
    research.run = null
    research.open = null
    research.error = message(error)
  }
}

export async function stopRun(): Promise<void> {
  if (!research.run) return
  research.run.stopping = true
  await window.api.research.cancel().catch(() => undefined)
}

export async function translate(): Promise<void> {
  const open = research.open
  if (!open || !open.complete || research.translating) return
  research.error = ''
  research.translating = { id: idOf(open.symbol, open.kind), text: '' }
  research.chinese = true
  try {
    await window.api.research.translate(open.symbol, open.kind)
  } catch (error) {
    research.translating = null
    research.error = message(error)
  }
}

export function stopTranslate(): void {
  const open = research.open
  if (open) void window.api.research.stopTranslate(open.symbol, open.kind)
  research.translating = null
}
