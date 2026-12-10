/**
 * What the main process and the window say to each other. The engine's own event envelopes pass through
 * as they are; everything else is shaped here.
 */

export type Mode = 'auto' | 'plan'

/** One engine event envelope (see core/contracts/events.ts), loosely typed for the window. */
export interface EngineEnvelope {
  seq: number
  ts: string
  session: string
  turn?: string
  run?: string
  parent?: string
  event: { type: string; [key: string]: unknown }
}

export interface SessionSummary {
  id: string
  title: string
  created: string
  updated: string
  turns: number
}

export interface OpenedSession {
  id: string
  /** Events of earlier turns, to show again. */
  events: EngineEnvelope[]
  model: string
}

export const MARKET_KEYS = ['crypto', 'us', 'hk', 'cn'] as const
export type MarketKey = (typeof MARKET_KEYS)[number]

export interface MarketItem {
  symbol: string
  name: string
  exchange: string | null
  currency: string | null
  price: number | null
  change: number | null
  changePercent: number | null
  marketCap: number | null
}

export interface PricePoint {
  time: number
  close: number
}

export const PROVIDERS = [
  'openai-compatible',
  'anthropic',
  'openai',
  'google',
  'deepseek',
  'openrouter',
  'tauric'
] as const
export type Provider = (typeof PROVIDERS)[number]

export interface ModelOption {
  id: string
  name: string
  role: string
  context?: number
}

/** The settings the window may read: never a key's value, only whether one is there. */
export interface SettingsView {
  provider: Provider | null
  model: string | null
  baseURL: string | null
  contextWindow: number | null
  keys: Partial<Record<Provider | 'model', boolean>>
  tauricKey: boolean
  problems: string[]
}

export interface SettingsInput {
  provider: Provider
  model: string
  baseURL?: string
  contextWindow?: number
  /** A key to store for this provider; left out keeps the stored one. */
  apiKey?: string
}

export interface ExportRequest {
  format: 'pdf' | 'md'
  title: string
  markdown: string
  html?: string
}
