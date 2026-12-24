/**
 * The engine's event stream folded into what the window shows: one entry per question, with its agents,
 * tool calls, plan, the questions the agent asked back, the answer and its sources.
 */

import type { EngineEnvelope, Mode } from '@shared/protocol'

export interface ToolStep {
  call: string
  name: string
  label: string
  status: 'running' | 'done' | 'failed'
  summary?: string
  source?: string
}

export interface AgentRun {
  run: string
  agent: string
  label: string
  status: 'running' | 'done' | 'failed' | 'capped'
  tools: ToolStep[]
}

export interface PlanStep {
  text: string
  status: 'pending' | 'active' | 'done' | 'skipped'
}

export interface AskedQuestion {
  header: string
  question: string
  options: { label: string; note?: string }[]
}

export interface Source {
  n: number
  id: string
  tool: string
  label: string
  source: string
  asOf?: string
}

export interface TurnView {
  id: string
  question: string
  mode: Mode
  status: 'running' | 'done' | 'failed' | 'cancelled'
  /** The main agent's answer as it streams in, then as finished. */
  answer: string
  sources: Source[]
  agents: AgentRun[]
  plan: PlanStep[]
  asked: AskedQuestion[]
  notices: string[]
  error?: string
  durationMs?: number
  tokens?: { input: number; output: number }
  /** A plan-mode turn that proposed a plan without carrying it out yet. */
  planProposed: boolean
  worked: boolean
}

const AGENT_LABELS: Record<string, string> = {
  main: '主分析师',
  equity: '公司研究',
  macro: '宏观策略',
  quant: '量化研究',
  risk: '风险分析'
}

export function agentLabel(agent: string, label?: string): string {
  return AGENT_LABELS[agent] ?? label ?? agent
}

const CITED = String.raw`e[1-9]\d*(?:\s*[-\u2013\u2014]\s*e[1-9]\d*)?`
const CITATION = new RegExp(String.raw`\[\s*(${CITED}(?:\s*[,;]\s*${CITED})*)\s*\]`, 'g')

/**
 * Replace the engine's citation ids ([e7], [e3-e5, e9]) with the numbers of its sources, and an id with
 * no source with a question mark: the same rule as the engine's own (core/contracts/citations.ts).
 */
export function numberCitations(text: string, sources: Pick<Source, 'id' | 'n'>[]): string {
  const numbers = new Map(sources.map((source) => [source.id, source.n]))
  return text.replace(CITATION, (_, group: string) => {
    const ids = group.split(/[,;]/).flatMap((item) => {
      const [from = '', to] = item.split(/[-\u2013\u2014]/).map((end) => end.trim())
      if (!to || to === from) return [from]
      const [a, b] = [Number(from.slice(1)), Number(to.slice(1))]
      const step = a <= b ? 1 : -1
      const between: string[] = []
      for (let n = a + step; n !== b; n += step) if (numbers.has(`e${n}`)) between.push(`e${n}`)
      return [from, ...between, to]
    })
    return `[${[...new Set(ids.map((id) => numbers.get(id) ?? '?'))].join(', ')}]`
  })
}

function newTurn(id: string, question: string, mode: Mode): TurnView {
  return {
    id,
    question,
    mode,
    status: 'running',
    answer: '',
    sources: [],
    agents: [],
    plan: [],
    asked: [],
    notices: [],
    planProposed: false,
    worked: false
  }
}

/** Fold one envelope into `turns` (changed in place, for Vue's reactivity). */
export function apply(turns: TurnView[], envelope: EngineEnvelope): void {
  const { event } = envelope
  if (event.type === 'turn.started') {
    turns.push(newTurn(envelope.turn ?? String(turns.length), String(event.question ?? ''), (event.mode as Mode) ?? 'auto'))
    return
  }
  const turn = turns.findLast((item) => item.id === envelope.turn) ?? turns.at(-1)
  if (!turn) return
  const isMain = !envelope.parent
  const run = envelope.run ? turn.agents.find((agent) => agent.run === envelope.run) : undefined

  switch (event.type) {
    case 'agent.started': {
      if (!isMain) {
        turn.worked = true
        turn.agents.push({
          run: envelope.run ?? '',
          agent: String(event.agent),
          label: agentLabel(String(event.agent), event.label as string | undefined),
          status: 'running',
          tools: []
        })
      }
      break
    }
    case 'agent.completed':
      if (run) run.status = 'done'
      break
    case 'agent.failed':
      if (run) run.status = 'failed'
      break
    case 'agent.capped':
      if (run) run.status = 'capped'
      break
    case 'tool.called': {
      const kind = event.kind as string | undefined
      if (kind === 'compute' || kind === 'agent') turn.worked = true
      if (event.name === 'run_agent') break
      const step: ToolStep = {
        call: String(event.call),
        name: String(event.name),
        label: String(event.label ?? ''),
        status: 'running'
      }
      if (run) run.tools.push(step)
      else if (isMain) mainRun(turn).tools.push(step)
      break
    }
    case 'tool.completed':
    case 'tool.failed': {
      const step = findStep(turn, String(event.call))
      if (step) {
        step.status = event.type === 'tool.completed' ? 'done' : 'failed'
        if (event.summary) step.summary = String(event.summary)
        if (event.source) step.source = String(event.source)
      }
      break
    }
    case 'model.text.delta':
      if (isMain) turn.answer += String(event.text ?? '')
      break
    case 'plan.updated':
      if (isMain) turn.plan = (event.steps as PlanStep[]) ?? []
      break
    case 'question.asked':
      if (isMain) turn.asked = (event.questions as AskedQuestion[]) ?? []
      break
    case 'notice':
      if (isMain && event.level !== 'info') turn.notices.push(String(event.text))
      break
    case 'turn.completed': {
      turn.status = 'done'
      turn.sources = (event.sources as Source[]) ?? []
      turn.answer = numberCitations(String(event.answer ?? turn.answer), turn.sources)
      turn.durationMs = Number(event.durationMs ?? 0)
      const usage = event.usage as { inputTokens: number; outputTokens: number } | undefined
      if (usage) turn.tokens = { input: usage.inputTokens, output: usage.outputTokens }
      turn.planProposed = turn.mode === 'plan' && !turn.asked.length && !turn.worked && turn.plan.length > 0
      for (const agent of turn.agents) if (agent.status === 'running') agent.status = 'done'
      break
    }
    case 'turn.failed':
      turn.status = 'failed'
      turn.error = String((event.error as { message?: string } | undefined)?.message ?? '分析失败')
      break
    case 'turn.cancelled':
      turn.status = 'cancelled'
      break
  }
}

function mainRun(turn: TurnView): AgentRun {
  let main = turn.agents.find((agent) => agent.agent === 'main')
  if (!main) {
    main = { run: 'main', agent: 'main', label: AGENT_LABELS.main as string, status: 'running', tools: [] }
    turn.agents.unshift(main)
  }
  return main
}

function findStep(turn: TurnView, call: string): ToolStep | undefined {
  for (const agent of turn.agents) {
    const step = agent.tools.find((tool) => tool.call === call)
    if (step) return step
  }
  return undefined
}

export function sourceLine(source: Source): string {
  if (source.tool === 'run_agent') return `${source.source} 报告`
  const about = [source.source, source.asOf ? `截至 ${source.asOf}` : ''].filter(Boolean).join('，')
  return `${source.tool}${source.label ? ` ${source.label}` : ''}（${about}）`
}
