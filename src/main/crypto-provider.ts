/**
 * Crypto quotes and daily bars for the engine from Binance's market-data-only host (no key, no sign-in),
 * added from outside `core/` so the engine syncs from upstream unchanged. The engine's routing table has
 * fixed provider names, so Binance shares Yahoo's place: a `crypto:` key (crypto:BTC-USDT) goes to
 * Binance, anything else to Yahoo as before. Tauric, when configured, is still asked first.
 */

import { addDays } from '@core/contracts/dates.js'
import type { Call, DailyBar, DailyBars, DataProvider, Instrument, Quote } from '@core/data/capabilities.js'
import { DataError } from '@core/data/errors.js'
import { parseInstrument } from '@core/data/instrument-key.js'
import type { Providers } from '@core/data/router.js'

const NAME = 'Binance'
const BASE = 'https://data-api.binance.vision/api/v3'
const REQUEST_MS = 20_000
/** The most daily bars Binance returns in one call. */
const PAGE = 1000
const DAY_MS = 86_400_000

type Ticker = {
  symbol: string
  lastPrice: string
  prevClosePrice: string
  priceChange: string
  priceChangePercent: string
  openPrice: string
  highPrice: string
  lowPrice: string
  volume: string
  quoteVolume: string
  closeTime: number
}
/** open time, open, high, low, close, volume, close time, ... */
type Kline = [number, string, string, string, string, string, number, ...unknown[]]

const isCrypto = (key: string): boolean => parseInstrument(key).kind === 'crypto'

/** BTC-USDT as Binance spells it (BTCUSDT), and the parts of the pair. */
function pairOf(key: string): { symbol: string; base: string; quote: string } {
  const { id } = parseInstrument(key)
  const [base = '', quote = ''] = id.split('-', 2)
  return { symbol: `${base}${quote}`, base, quote }
}

function instrumentOf(key: string): Instrument {
  const { base, quote } = pairOf(key)
  return { key: `crypto:${base}-${quote}`, name: `${base}/${quote}`, currency: quote, venue: NAME }
}

const num = (text: string | undefined): number | null => {
  const value = Number(text)
  return text !== undefined && Number.isFinite(value) ? value : null
}

const utcDate = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

async function get<T>(path: string, key: string, call?: Call): Promise<T> {
  const deadline = AbortSignal.timeout(REQUEST_MS)
  const signal = call?.signal ? AbortSignal.any([call.signal, deadline]) : deadline
  let response: Response
  try {
    response = await fetch(`${BASE}${path}`, { signal })
  } catch (cause) {
    if (call?.signal?.aborted) throw cause
    throw new DataError('unavailable', `Binance could not be reached (${(cause as Error).message})`, { source: NAME })
  }
  if (response.ok) return (await response.json()) as T
  const body = (await response.json().catch(() => null)) as { code?: number; msg?: string } | null
  const details = { source: NAME, status: response.status }
  // -1121: no such symbol, which is an answer about the market.
  if (body?.code === -1121) throw new DataError('no_data', `Binance has no ${key} pair`, details)
  if (response.status === 429 || response.status === 418) {
    throw new DataError('rate_limited', 'Binance is limiting requests', details)
  }
  if (response.status === 451 || response.status === 403) {
    throw new DataError('rejected', `Binance refused the request from here (HTTP ${response.status})`, details)
  }
  throw new DataError('unavailable', `Binance answered HTTP ${response.status}${body?.msg ? ` (${body.msg})` : ''}`, details)
}

async function quote(key: string, call?: Call): Promise<Quote> {
  const { symbol } = pairOf(key)
  const t = await get<Ticker>(`/ticker/24hr?symbol=${encodeURIComponent(symbol)}`, key, call)
  return {
    instrument: instrumentOf(key),
    quote_kind: 'last',
    price: num(t.lastPrice),
    price_basis: 'as traded',
    price_time: new Date(t.closeTime).toISOString(),
    session_date: null,
    market_state: 'open',
    previous_close: num(t.prevClosePrice),
    change: num(t.priceChange),
    change_percent: num(t.priceChangePercent),
    change_from: '24 hours earlier',
    day: {
      kind: 'rolling_24h',
      open: num(t.openPrice),
      high: num(t.highPrice),
      low: num(t.lowPrice),
      volume: num(t.volume),
      quote_volume: num(t.quoteVolume)
    },
    range_52w: null,
    market_cap: null
  }
}

/** Completed UTC days from `from` to `to`; the day under way is not a daily bar yet. */
async function daily(key: string, window: { from: string; to: string }, call?: Call): Promise<DailyBars> {
  const { symbol } = pairOf(key)
  const start = Date.parse(`${window.from}T00:00:00Z`)
  const end = Math.min(Date.parse(`${window.to}T00:00:00Z`) + DAY_MS - 1, Date.now())
  const rows: Kline[] = []
  for (let cursor = start; cursor <= end; ) {
    const page = await get<Kline[]>(
      `/klines?symbol=${encodeURIComponent(symbol)}&interval=1d&startTime=${cursor}&endTime=${end}&limit=${PAGE}`,
      key,
      call
    )
    rows.push(...page)
    const last = page.at(-1)
    if (page.length < PAGE || !last) break
    cursor = last[0] + DAY_MS
  }
  const now = Date.now()
  const bars: DailyBar[] = rows
    .filter((row) => row[6] < now)
    .map((row) => ({
      date: utcDate(row[0]),
      open: num(row[1]),
      high: num(row[2]),
      low: num(row[3]),
      close: num(row[4]),
      volume: num(row[5]),
      revision: 'final' as const
    }))
  const first = bars[0]?.date ?? null
  return {
    instrument: instrumentOf(key),
    price_basis: 'as traded (UTC days)',
    bars,
    coverage: {
      from: first,
      through: bars.at(-1)?.date ?? null,
      // Crypto trades every day: a window that starts later than asked starts at the pair's listing.
      complete: null,
      ...(first && first > window.from ? { history_from: first } : {}),
      missing_sessions: 0
    },
    earlier_end: first === window.from ? addDays(window.from, -1) : null
  }
}

function unsupported(key: string): DataError {
  return new DataError('unsupported', `Binance serves crypto pairs only, not ${key}`, { source: NAME })
}

/** Binance's quotes and daily bars of crypto pairs, as an engine data provider. */
export function binanceProvider(): DataProvider {
  const single = (key: string, call?: Call): Promise<Quote> =>
    isCrypto(key) ? quote(key, call) : Promise.reject(unsupported(key))
  const bars = (key: string, window: { from: string; to: string }, call?: Call): Promise<DailyBars> =>
    isCrypto(key) ? daily(key, window, call) : Promise.reject(unsupported(key))
  return {
    name: NAME,
    capabilities: {
      quotes: {
        quote: single,
        many: async (keys, call) => {
          const answers = await Promise.allSettled(keys.map((key) => single(key, call)))
          return {
            quotes: answers.flatMap((answer, i) =>
              answer.status === 'fulfilled' ? [{ instrument: keys[i] as string, quote: answer.value }] : []
            ),
            errors: answers.flatMap((answer, i) =>
              answer.status === 'rejected'
                ? [
                    {
                      instrument: keys[i] as string,
                      message: answer.reason instanceof Error ? answer.reason.message : String(answer.reason),
                      ...(answer.reason instanceof DataError ? { kind: answer.reason.kind } : {})
                    }
                  ]
                : []
            )
          }
        }
      },
      priceHistory: {
        daily: bars,
        dailyPair: async ([first, second], window, call) => [
          await bars(first, window, call),
          await bars(second, window, call)
        ]
      }
    }
  }
}

/**
 * `stocks` (Yahoo) and `crypto` (Binance) as one provider: each key goes to the one that serves its kind.
 * Batches are split by kind; a pair of bars must come from one source, so a mixed pair is not served.
 */
export function joined(stocks: DataProvider, crypto: DataProvider): DataProvider {
  const pick = (key: string): DataProvider => (isCrypto(key) ? crypto : stocks)
  const stockQuotes = stocks.capabilities.quotes
  const stockHistory = stocks.capabilities.priceHistory
  const cryptoQuotes = crypto.capabilities.quotes!
  const cryptoHistory = crypto.capabilities.priceHistory!
  const quotesOf = (key: string) => (isCrypto(key) ? cryptoQuotes : stockQuotes)
  const historyOf = (key: string) => (isCrypto(key) ? cryptoHistory : stockHistory)
  const missing = (key: string, what: string): DataError =>
    new DataError('unsupported', `${pick(key).name} does not serve ${what}`, { source: pick(key).name })
  return {
    ...stocks,
    name: `${stocks.name} / ${crypto.name}`,
    capabilities: {
      ...stocks.capabilities,
      quotes: {
        quote: (key, call) => {
          const fn = quotesOf(key)?.quote
          return fn ? fn(key, call) : Promise.reject(missing(key, 'quotes'))
        },
        many: async (keys, call) => {
          const groups = [keys.filter((key) => !isCrypto(key)), keys.filter(isCrypto)]
          const answers = await Promise.all(
            groups.map(async (group) => {
              if (!group.length) return { quotes: [], errors: [] }
              const fn = quotesOf(group[0] as string)?.many
              if (!fn) throw missing(group[0] as string, 'quotes')
              return fn(group, call)
            })
          )
          return {
            quotes: answers.flatMap((answer) => answer.quotes),
            errors: answers.flatMap((answer) => answer.errors)
          }
        }
      },
      priceHistory: {
        ...stockHistory,
        daily: (key, window, call) => {
          const fn = historyOf(key)?.daily
          return fn ? fn(key, window, call) : Promise.reject(missing(key, 'daily bars'))
        },
        dailyPair: (keys, window, call) => {
          const [first, second] = keys
          if (isCrypto(first) !== isCrypto(second)) {
            return Promise.reject(
              new DataError('unsupported', `${first} and ${second} come from different sources here`, {
                source: `${stocks.name} / ${crypto.name}`
              })
            )
          }
          const fn = historyOf(first)?.dailyPair
          return fn ? fn(keys, window, call) : Promise.reject(missing(first, 'daily bars'))
        }
      }
    }
  }
}

/** This setup's providers with Binance's crypto added in Yahoo's place. */
export function withCrypto(providers: Providers): Providers {
  const stocks = providers.yahoo
  return { ...providers, yahoo: stocks ? joined(stocks, binanceProvider()) : binanceProvider() }
}
