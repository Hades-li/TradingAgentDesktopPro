/**
 * The TradingAgents engine, run in the main process: one open session at a time, its questions asked
 * through the engine and every event forwarded to the window. Keys stay here; the window never sees one.
 */

import { loadSettings, resolvePaths, type Settings } from '@core/config/index.js'
import { type Mode, VERSION } from '@core/contracts/index.js'
import {
  type Catalog,
  createEngine,
  dataProviders,
  dataToolNames,
  type EngineBuilder,
  listSessions,
  loadCatalog,
  modelReplayKey,
  resolveContextWindow,
  Session,
  savedRoute,
  type Turn
} from '@core/engine/index.js'
import type { EngineEnvelope, OpenedSession, SessionSummary } from '@shared/protocol'
import { withCrypto } from './crypto-provider'

type Send = (channel: string, payload: unknown) => void

export class EngineHost {
  readonly paths = resolvePaths()
  private session: Session | undefined
  private turn: Turn | undefined
  private catalog: Catalog | undefined

  constructor(private readonly send: Send) {}

  get busy(): boolean {
    return this.turn !== undefined
  }

  private async settings(): Promise<Settings & { model: NonNullable<Settings['model']> }> {
    const settings = await loadSettings(process.env, { paths: this.paths })
    if (!settings.model) {
      throw new Error(settings.problems[0] ?? '还没有配置模型，请先到“设置”里选择模型')
    }
    return settings as Settings & { model: NonNullable<Settings['model']> }
  }

  private async builder(): Promise<{ build: EngineBuilder; replayKey: string; label: string }> {
    const settings = await this.settings()
    const { model } = settings
    this.catalog ??= await loadCatalog(
      { agents: this.paths.agents, skills: this.paths.skills, shared: this.paths.sharedSkills },
      dataToolNames()
    ).catch(() => undefined)
    const context = await resolveContextWindow(model, { chatgptAuthPath: this.paths.chatgptAuth })
    const catalog = this.catalog
    const build: EngineBuilder = (init) =>
      createEngine({
        model,
        limits: settings.limits,
        ...(settings.tauricKey ? { tauricKey: settings.tauricKey } : {}),
        // The engine's own providers, with Binance's crypto pairs added from outside core/.
        providers: withCrypto(dataProviders(settings)),
        version: VERSION,
        contextWindow: context.window,
        modelLimits: {
          ...(context.input ? { input: context.input } : {}),
          ...(context.output ? { output: context.output } : {}),
        },
        dataDir: this.paths.home,
        chatgptAuthPath: this.paths.chatgptAuth,
        secrets: settings.keys,
        asks: true,
        ...(catalog ? { catalog } : {}),
        ...init
      })
    return { build, replayKey: modelReplayKey(model), label: `${model.provider}/${model.model}` }
  }

  private report = (problem: string): void => this.send('engine:notice', problem)

  /** Settings changed: the next session (or question) runs on them. */
  async reload(): Promise<void> {
    this.catalog = undefined
    if (this.session && !this.turn) {
      await this.session.close().catch(() => {})
      this.session = undefined
    }
  }

  async newSession(): Promise<OpenedSession> {
    if (this.turn) throw new Error('当前分析还在进行，请先停止')
    const { build, label } = await this.builder()
    const next = await Session.start(this.paths.home, build, this.report)
    await this.session?.close().catch(() => {})
    this.session = next
    return { id: next.id, events: [], model: label }
  }

  async openSession(id: string): Promise<OpenedSession> {
    if (this.turn) throw new Error('当前分析还在进行，请先停止')
    const { build, replayKey, label } = await this.builder()
    await this.session?.close().catch(() => {})
    this.session = undefined
    const next = await Session.resume(this.paths.home, id, replayKey, build, this.report)
    this.session = next
    const route = await savedRoute(this.paths.home, id)
    return {
      id,
      events: next.replay.events as EngineEnvelope[],
      model: route ? `${route.provider}/${route.model}` : label
    }
  }

  async sessions(): Promise<SessionSummary[]> {
    const list = await listSessions(this.paths.home, { limit: 100 })
    return list.map((item) => ({
      id: item.id,
      title: item.title,
      created: item.created,
      updated: item.updated.toISOString(),
      turns: item.turns
    }))
  }

  /** Ask in the open session (a new one when none is open); events reach the window as they come. */
  async ask(question: string, mode: Mode): Promise<string> {
    if (this.turn) throw new Error('当前分析还在进行')
    if (!this.session) await this.newSession()
    const session = this.session as Session
    const turn = session.ask(question, { mode })
    this.turn = turn
    void (async () => {
      try {
        for await (const envelope of turn.events) this.send('engine:event', envelope)
      } catch (error) {
        this.send('engine:notice', error instanceof Error ? error.message : String(error))
      } finally {
        await turn.outcome.catch(() => undefined)
        if (this.turn === turn) this.turn = undefined
        this.send('engine:idle', session.id)
      }
    })()
    return session.id
  }

  cancel(): void {
    this.turn?.cancel()
  }

  async close(): Promise<void> {
    this.turn?.cancel()
    await this.session?.close().catch(() => {})
  }
}
