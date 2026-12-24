/**
 * Tauric's official research reports (US listings only): the shared daily report, read as one data
 * request, and a fresh run (AI credits), streamed to the window. Reports are kept on disk per symbol,
 * with their Chinese translation, which the user's own model writes (no Tauric credits).
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import { loadSettings, type Paths } from '@core/config/index.js'
import { providerOf } from '@core/models/providers.js'
import type { ResearchEvent, ResearchKind, ResearchReport, TauricCredits } from '@shared/protocol'

const API = 'https://api.tauric.ai'

type Send = (channel: string, payload: unknown) => void

class TauricError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string
  ) {
    super(message)
  }
}

const TRANSLATE_PROMPT = [
  '你是金融研报翻译。把用户给的英文股票研究报告完整翻译成简体中文。',
  '要求：保留全部 Markdown 结构（标题、列表、表格、加粗）、数字、日期、股票代码和引用标记，不删减、不总结、不加评论。',
  '常见术语用中文业内说法（如 EPS 每股收益、free cash flow 自由现金流、guidance 业绩指引），公司名保留英文。',
  '只输出译文。'
].join('\n')

/** A Yahoo US symbol as Tauric spells it (BRK-B is BRK.B). */
export function tauricSymbol(symbol: string): string {
  return symbol.trim().toUpperCase().replaceAll('-', '.')
}

function utcDate(): string {
  return new Date().toISOString().slice(0, 10)
}

function friendly(status: number, code: string | undefined, fallback: string): string {
  if (status === 401 || status === 403) return 'Tauric Key 无效或没有权限，请到“设置”里检查'
  if (code === 'not_registered' || code === 'not_supported' || status === 404) return 'Tauric 没有收录这个标的的研报（只覆盖美国上市公司）'
  if (code === 'quota_exhausted') return '今天的 Tauric 点数已用完，北京时间早上 8 点重置'
  if (code === 'concurrency_limit_reached') return '同时进行的研报太多，请稍后再试'
  if (code === 'rate_limit_exceeded') return '请求太频繁，请稍后再试'
  if (status === 503) return '研报暂时不可用，请稍后再试'
  return fallback
}

export class ResearchHost {
  private run: { id: string | null; symbol: string; abort: AbortController } | null = null
  private translating = new Map<string, AbortController>()

  constructor(
    private readonly paths: Paths,
    private readonly send: Send
  ) {}

  get busy(): boolean {
    return this.run !== null
  }

  private async key(): Promise<string> {
    const settings = await loadSettings(process.env, { paths: this.paths })
    if (!settings.tauricKey) throw new Error('还没有配置 Tauric Key，请先到“设置”里填写')
    return settings.tauricKey
  }

  private async call(path: string, init: RequestInit = {}): Promise<Response> {
    const response = await fetch(`${API}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${await this.key()}`, 'Content-Type': 'application/json', ...init.headers }
    })
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: { code?: string; message?: string } }
      const code = body.error?.code
      throw new TauricError(friendly(response.status, code, body.error?.message ?? `Tauric 返回 HTTP ${response.status}`), response.status, code)
    }
    return response
  }

  private file(symbol: string, kind: ResearchKind): string {
    return join(app.getPath('userData'), 'research', `${tauricSymbol(symbol).replace(/[^A-Z0-9.]/g, '_')}-${kind}.json`)
  }

  private async save(report: ResearchReport): Promise<void> {
    const path = this.file(report.symbol, report.kind)
    await mkdir(join(path, '..'), { recursive: true })
    await writeFile(path, JSON.stringify(report), 'utf8')
  }

  /** The report kept on disk for `symbol`, if any. */
  async saved(symbol: string, kind: ResearchKind): Promise<ResearchReport | null> {
    try {
      return JSON.parse(await readFile(this.file(symbol, kind), 'utf8')) as ResearchReport
    } catch {
      return null
    }
  }

  async credits(): Promise<TauricCredits> {
    const response = await this.call('/v1/account/usage')
    const body = (await response.json()) as {
      account: {
        // `held` is Tauric API 2.x's name for what 3.0.0 calls `reserved_credits`.
        pools: { id: string; allowance: number; used: number; held?: number; reserved_credits?: number; resets_at: string }[]
        balance?: { remaining?: number } | null
      }
    }
    const pool = (id: string) => {
      const found = body.account.pools.find((item) => item.id === id)
      if (!found) return null
      const reserved = found.reserved_credits ?? found.held ?? 0
      return { allowance: found.allowance, left: Math.max(0, found.allowance - found.used - reserved) }
    }
    return {
      data: pool('data'),
      ai: pool('ai'),
      balance: body.account.balance?.remaining ?? null,
      resetsAt: body.account.pools[0]?.resets_at ?? null
    }
  }

  /** The newest shared daily report for `symbol`: one data credit, no AI credits. */
  async shared(symbol: string, name: string): Promise<ResearchReport> {
    const response = await this.call(`/v1/securities/${encodeURIComponent(tauricSymbol(symbol))}/research`)
    const body = (await response.json()) as {
      stance: ResearchReport['stance']
      report: string
      generated_at: string | null
      data_session: string
    }
    const previous = await this.saved(symbol, 'shared')
    const report: ResearchReport = {
      symbol: tauricSymbol(symbol),
      name,
      kind: 'shared',
      stance: body.stance,
      report: body.report,
      generatedAt: body.generated_at,
      dataSession: body.data_session,
      complete: true,
      // A translation stays only with the text it was made from.
      ...(previous?.report === body.report && previous.translated ? { translated: previous.translated } : {})
    }
    await this.save(report)
    return report
  }

  /** Start a fresh run; its stream reaches the window as `research:event`. */
  async start(symbol: string, name: string): Promise<void> {
    if (this.run) throw new Error('已经有一份研报在生成，请等它完成或先停止')
    const abort = new AbortController()
    const current = { id: null as string | null, symbol: tauricSymbol(symbol), abort }
    this.run = current
    const emit = (event: ResearchEvent): void => this.send('research:event', event)
    let response: Response
    try {
      response = await this.call('/v1/research/runs', {
        method: 'POST',
        headers: { Accept: 'text/event-stream' },
        body: JSON.stringify({ symbol: current.symbol, date: utcDate() }),
        signal: abort.signal
      })
    } catch (error) {
      this.run = null
      throw error
    }
    void this.follow(response, current, name, emit)
  }

  private async follow(
    response: Response,
    current: { id: string | null; symbol: string; abort: AbortController },
    name: string,
    emit: (event: ResearchEvent) => void
  ): Promise<void> {
    let text = ''
    let stance: ResearchReport['stance'] = null
    let ended = false
    /** An `error` frame's code and message; the `completion` event that follows it has the charge. */
    let failure: { code: string; message: string | null } | null = null
    const finish = async (event: Extract<ResearchEvent, { type: 'done' }>): Promise<void> => {
      if (ended) return
      ended = true
      if (event.report) await this.save(event.report).catch(() => undefined)
      emit(event)
    }
    try {
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
      let buffer = ''
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += value
        let cut: number
        while ((cut = buffer.indexOf('\n\n')) >= 0) {
          const frame = buffer.slice(0, cut)
          buffer = buffer.slice(cut + 2)
          let name_ = 'message'
          const data: string[] = []
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) name_ = line.slice(6).trim()
            else if (line.startsWith('data:')) data.push(line.slice(5).trimStart())
          }
          const raw = data.join('\n')
          if (!raw || raw === '[DONE]') continue
          let json: Record<string, unknown>
          try {
            json = JSON.parse(raw) as Record<string, unknown>
          } catch {
            continue
          }
          if (name_ === 'run') {
            current.id = typeof json.id === 'string' ? json.id : current.id
          } else if (name_ === 'progress') {
            emit({ type: 'progress', step: Number(json.step), total: Number(json.total) || 0 })
          } else if (name_ === 'model_started') {
            emit({ type: 'writing', reserved: Number(json.reserved_credits) || null })
          } else if (name_ === 'reasoning') {
            emit({ type: 'thinking' })
          } else if (typeof json.error === 'string') {
            failure = { code: json.error, message: typeof json.message === 'string' ? json.message : null }
          } else if (name_ === 'completion') {
            const complete = json.complete === true
            const usage = json.usage as { charged_credits?: number | null } | undefined
            const message = typeof json.message === 'string' ? json.message : (failure?.message ?? null)
            const report: ResearchReport | null = text
              ? {
                  symbol: current.symbol,
                  name,
                  kind: 'run',
                  stance,
                  report: text,
                  generatedAt: new Date().toISOString(),
                  dataSession: utcDate(),
                  complete
                }
              : null
            await finish({
              type: 'done',
              complete,
              reason: (json.complete_reason as string | null) ?? failure?.code ?? null,
              message,
              charged: usage?.charged_credits ?? null,
              report
            })
          } else {
            const choices = json.choices as { delta?: { content?: string } }[] | undefined
            const delta = choices?.[0]?.delta?.content
            if (delta) {
              text += delta
              emit({ type: 'text', delta })
            }
          }
        }
      }
      if (!ended && current.id) {
        // The stream closed without a verdict: the run goes on at Tauric; read what it saved.
        const saved = await this.call(`/v1/research/runs/${current.id}/report`)
          .then((r) => r.json() as Promise<{ report: string; stance: ResearchReport['stance'] }>)
          .catch(() => null)
        if (saved) stance = saved.stance
        await finish({
          type: 'done',
          complete: Boolean(saved),
          reason: saved ? null : (failure?.code ?? 'stream_closed'),
          message: saved ? null : failure ? failure.message : '连接中断，研报仍在 Tauric 生成，可稍后在 tauric.ai 查看',
          charged: null,
          report: saved
            ? { symbol: current.symbol, name, kind: 'run', stance, report: saved.report, generatedAt: new Date().toISOString(), dataSession: utcDate(), complete: true }
            : null
        })
      }
    } catch (error) {
      await finish({
        type: 'done',
        complete: false,
        reason: current.abort.signal.aborted ? 'cancelled' : 'error',
        message: error instanceof Error ? error.message : String(error),
        charged: null,
        report: null
      })
    } finally {
      if (this.run === current) this.run = null
      // The finished run's stance is on its saved report; fetch it so the window can show it.
      if (current.id) {
        const saved = await this.call(`/v1/research/runs/${current.id}/report`)
          .then((r) => r.json() as Promise<{ stance: ResearchReport['stance'] }>)
          .catch(() => null)
        if (saved?.stance) {
          const kept = await this.saved(current.symbol, 'run')
          if (kept) {
            kept.stance = saved.stance
            await this.save(kept).catch(() => undefined)
            emit({ type: 'stance', stance: saved.stance })
          }
        }
      }
    }
  }

  /** Stop the run in progress: only Tauric's cancel route stops it (closing the stream does not). */
  async cancel(): Promise<void> {
    const current = this.run
    if (!current) return
    if (current.id) await this.call(`/v1/research/runs/${current.id}/cancel`, { method: 'POST' }).catch(() => undefined)
    else current.abort.abort()
  }

  /** Translate a kept report with the user's own model; the text streams as `research:translation`. */
  async translate(symbol: string, kind: ResearchKind): Promise<void> {
    const report = await this.saved(symbol, kind)
    if (!report) throw new Error('找不到这份研报')
    const id = `${report.symbol}-${kind}`
    if (this.translating.has(id)) return
    const settings = await loadSettings(process.env, { paths: this.paths })
    if (!settings.model) throw new Error('还没有配置模型，请先到“设置”里选择模型')
    const client = providerOf(settings.model).client({ secrets: settings.keys })
    const abort = new AbortController()
    this.translating.set(id, abort)
    const emit = (payload: { delta?: string; done?: boolean; error?: string }): void =>
      this.send('research:translation', { symbol: report.symbol, kind, ...payload })
    void (async () => {
      let text = ''
      try {
        for await (const chunk of client.stream(
          {
            system: TRANSLATE_PROMPT,
            messages: [{ role: 'user', text: report.report }],
            tools: [],
            sampling: { thinking: false },
            maxOutputTokens: 32_000
          },
          abort.signal
        )) {
          if (chunk.type === 'text') {
            text += chunk.text
            emit({ delta: chunk.text })
          } else if (chunk.type === 'error') {
            throw new Error(chunk.error.message)
          }
        }
        if (abort.signal.aborted) return
        const latest = (await this.saved(report.symbol, kind)) ?? report
        if (latest.report === report.report) await this.save({ ...latest, translated: text })
        emit({ done: true })
      } catch (error) {
        emit({ error: error instanceof Error ? error.message : String(error) })
      } finally {
        this.translating.delete(id)
      }
    })()
  }

  stopTranslate(symbol: string, kind: ResearchKind): void {
    this.translating.get(`${tauricSymbol(symbol)}-${kind}`)?.abort()
  }
}
