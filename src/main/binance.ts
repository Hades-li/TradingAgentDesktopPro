/**
 * The crypto market: Binance spot pairs quoted in USDT, from Binance's market-data-only host, which
 * needs no API key or sign-in. Pairs are shown the way the engine keys them (BTC-USDT).
 */

import { session } from 'electron'
import type { MarketItem, PricePoint } from '@shared/protocol'

const BASE = 'https://data-api.binance.vision/api/v3'
const QUOTE = 'USDT'
const LIST_SIZE = 50
const SEARCH_SIZE = 25
const TTL_MS = 60 * 1000
const RANGE_DAYS: Record<string, number> = { '1mo': 30, '3mo': 90, '6mo': 180, '1y': 365 }

interface Ticker {
  symbol: string
  lastPrice: string
  priceChange: string
  priceChangePercent: string
  quoteVolume: string
}

async function json<T>(path: string): Promise<T> {
  const response = await session.defaultSession.fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(15_000) })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { msg?: string } | null
    throw new Error(`币安行情服务返回 HTTP ${response.status}${body?.msg ? `（${body.msg}）` : ''}`)
  }
  return (await response.json()) as T
}

const num = (text: string): number | null => {
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

function toItem(ticker: Ticker): MarketItem {
  const base = ticker.symbol.slice(0, -QUOTE.length)
  return {
    symbol: `${base}-${QUOTE}`,
    name: base,
    exchange: 'Binance',
    currency: QUOTE,
    price: num(ticker.lastPrice),
    change: num(ticker.priceChange),
    changePercent: num(ticker.priceChangePercent),
    marketCap: null,
    volume: num(ticker.quoteVolume)
  }
}

let all: { at: number; items: MarketItem[] } | null = null

/** Every trading USDT pair, largest 24-hour turnover first; one call (weight 80) a minute at most. */
async function pairs(fresh: boolean): Promise<MarketItem[]> {
  if (!fresh && all && Date.now() - all.at < TTL_MS) return all.items
  const tickers = await json<Ticker[]>('/ticker/24hr?symbolStatus=TRADING')
  const items = tickers
    .filter((ticker) => ticker.symbol.endsWith(QUOTE) && ticker.symbol.length > QUOTE.length)
    .map(toItem)
    .sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0))
  all = { at: Date.now(), items }
  return items
}

export async function cryptoList(fresh = false): Promise<MarketItem[]> {
  return (await pairs(fresh)).slice(0, LIST_SIZE)
}

/** Pairs whose coin matches `text` (BTC, btc-usdt, BTC/USDT, BTCUSDT): exact first, then by prefix, then anywhere. */
export async function cryptoSearch(text: string): Promise<MarketItem[]> {
  const q = text.trim().toUpperCase().replace(/[\s/_-]/g, '')
  const coin = q.length > QUOTE.length && q.endsWith(QUOTE) ? q.slice(0, -QUOTE.length) : q
  if (!coin) return []
  const rank = (name: string): number => (name === coin ? 0 : name.startsWith(coin) ? 1 : 2)
  return (await pairs(false))
    .filter((item) => item.name.includes(coin))
    .sort((a, b) => rank(a.name) - rank(b.name))
    .slice(0, SEARCH_SIZE)
}

export const isCryptoSymbol = (symbol: string): boolean => symbol.endsWith(`-${QUOTE}`)

/** Daily closes of a BTC-USDT style pair for the last `range` (1mo, 3mo, 6mo, 1y). */
export async function cryptoHistory(symbol: string, range = '3mo'): Promise<PricePoint[]> {
  const pair = symbol.replace('-', '')
  const limit = RANGE_DAYS[range] ?? 90
  const klines = await json<[number, string, string, string, string][]>(
    `/uiKlines?symbol=${encodeURIComponent(pair)}&interval=1d&limit=${limit}`
  )
  return klines.flatMap(([openTime, , , , close]) => {
    const value = num(close)
    return value === null ? [] : [{ time: Math.floor(openTime / 1000), close: value }]
  })
}
