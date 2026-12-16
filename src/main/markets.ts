/**
 * Market lists, search and price history. Stocks are read from Yahoo Finance in the main process through
 * Chromium's network stack (Yahoo rate-limits Node's TLS client and needs its cookie on each call); Yahoo is
 * also the engine's key-free source for quotes and prices. Crypto is Binance's USDT pairs (see binance.ts).
 * The A-share list and search come from Sina (see sina.ts), with Yahoo as the fallback.
 */

import { session } from 'electron'
import type { MarketItem, MarketKey, PricePoint } from '@shared/protocol'
import { cryptoHistory, cryptoList, cryptoSearch, isCryptoSymbol } from './binance'
import { sinaCnList, sinaCnSearch } from './sina'

type StockMarket = Exclude<MarketKey, 'crypto'>

interface YahooQuote {
  symbol?: string
  quoteType?: string
  exchange?: string
  fullExchangeName?: string
  exchDisp?: string
  shortName?: string
  longName?: string
  shortname?: string
  longname?: string
  currency?: string
  regularMarketPrice?: number
  regularMarketChange?: number
  regularMarketChangePercent?: number
  marketCap?: number
}

const LIST_SIZE = 50
const SEARCH_SIZE = 25
const LIST_TTL_MS = 60 * 1000
const US_EXCHANGES = ['NMS', 'NYQ', 'NGM', 'NCM', 'ASE']
const CN_EXCHANGES = ['SHH', 'SHZ']
const TRADABLE_TYPES = ['EQUITY', 'ETF']
const CHINESE = { lang: 'zh-CN', region: 'CN' }
const ENGLISH = { lang: 'en-US', region: 'US' }

function get(url: string, init: RequestInit = {}): Promise<Response> {
  return session.defaultSession.fetch(url, {
    credentials: 'include',
    ...init,
    signal: AbortSignal.timeout(15_000)
  })
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await get(url, init)
  if (!response.ok) {
    const error = new Error(`行情服务返回 HTTP ${response.status}`) as Error & { status: number }
    error.status = response.status
    throw error
  }
  return (await response.json()) as T
}

function query(params: Record<string, string | number | boolean>): string {
  return new URLSearchParams(Object.entries(params).map(([key, value]): [string, string] => [key, String(value)])).toString()
}

let crumbRequest: Promise<string> | null = null

async function fetchCrumb(): Promise<string> {
  // fc.yahoo.com answers 404, but sets the cookie the crumb is bound to.
  await get('https://fc.yahoo.com').catch(() => undefined)
  const response = await get('https://query1.finance.yahoo.com/v1/test/getcrumb')
  const text = await response.text()
  if (!response.ok || !text) throw new Error('行情服务认证失败')
  return text
}

function crumb(): Promise<string> {
  crumbRequest ??= fetchCrumb().catch((error: unknown) => {
    crumbRequest = null
    throw error
  })
  return crumbRequest
}

async function withCrumb<T>(request: (crumb: string) => Promise<T>): Promise<T> {
  try {
    return await request(await crumb())
  } catch (error) {
    if ((error as { status?: number }).status !== 401) throw error
    crumbRequest = null
    return request(await crumb())
  }
}

const chineseNames = (market: MarketKey): boolean => market === 'hk' || market === 'cn'

function belongsTo(market: StockMarket, quote: YahooQuote): boolean {
  const symbol = quote.symbol ?? ''
  if (!TRADABLE_TYPES.includes(quote.quoteType ?? '')) return false
  if (market === 'hk') return symbol.endsWith('.HK')
  if (market === 'cn') return symbol.endsWith('.SS') || symbol.endsWith('.SZ')
  return US_EXCHANGES.includes(quote.exchange ?? '')
}

function toItem(quote: YahooQuote, chinese = false): MarketItem {
  const symbol = quote.symbol ?? ''
  const name = chinese
    ? (quote.longName || quote.shortName || quote.longname || quote.shortname || symbol).normalize('NFKC')
    : quote.shortName || quote.longName || quote.shortname || quote.longname || symbol
  return {
    symbol,
    name,
    exchange: quote.fullExchangeName || quote.exchDisp || quote.exchange || null,
    currency: quote.currency ?? null,
    price: quote.regularMarketPrice ?? null,
    change: quote.regularMarketChange ?? null,
    changePercent: quote.regularMarketChangePercent ?? null,
    marketCap: quote.marketCap ?? null
  }
}

function equityQuery(market: StockMarket): Record<string, unknown> {
  if (market === 'hk') return { operator: 'EQ', operands: ['region', 'hk'] }
  const exchanges = market === 'cn' ? CN_EXCHANGES : US_EXCHANGES
  return {
    operator: 'OR',
    operands: exchanges.map((exchange) => ({ operator: 'EQ', operands: ['exchange', exchange] }))
  }
}

type Screener = { finance: { result: { quotes?: YahooQuote[] }[] | null } }

async function screenEquities(market: StockMarket): Promise<YahooQuote[]> {
  const body = JSON.stringify({
    offset: 0,
    size: LIST_SIZE,
    sortField: 'intradaymarketcap',
    sortType: 'DESC',
    quoteType: 'EQUITY',
    userId: '',
    userIdType: 'guid',
    query: equityQuery(market)
  })
  const locale = chineseNames(market) ? CHINESE : ENGLISH
  return withCrumb(async (crumb) => {
    const data = await json<Screener>(
      `https://query1.finance.yahoo.com/v1/finance/screener?${query({ formatted: false, ...locale, crumb })}`,
      { method: 'POST', body, headers: { 'Content-Type': 'application/json' } }
    )
    return data.finance.result?.[0]?.quotes ?? []
  })
}

async function fullQuotes(symbols: string[], chinese: boolean): Promise<YahooQuote[]> {
  return withCrumb(async (crumb) => {
    const data = await json<{ quoteResponse: { result: YahooQuote[] | null } }>(
      `https://query1.finance.yahoo.com/v7/finance/quote?${query({
        symbols: symbols.join(','),
        ...(chinese ? CHINESE : ENGLISH),
        crumb
      })}`
    )
    return data.quoteResponse.result ?? []
  })
}

async function yahooList(market: StockMarket): Promise<MarketItem[]> {
  const quotes = await screenEquities(market)
  return quotes.filter((quote) => belongsTo(market, quote)).map((quote) => toItem(quote, chineseNames(market)))
}

const lists = new Map<StockMarket, { at: number; items: MarketItem[] }>()

/** The largest names in `market` by market cap (crypto: by 24h turnover), cached for a minute so tab switches stay instant. */
export async function marketList(market: MarketKey, fresh = false): Promise<MarketItem[]> {
  if (market === 'crypto') return cryptoList(fresh)
  const cached = lists.get(market)
  if (!fresh && cached && Date.now() - cached.at < LIST_TTL_MS) return cached.items
  const items = market === 'cn' ? await sinaCnList().catch(() => yahooList(market)) : await yahooList(market)
  lists.set(market, { at: Date.now(), items })
  return items
}

/** Symbol search narrowed to `market`, with prices (and Chinese names for HK and A-shares). */
export async function marketSearch(market: MarketKey, text: string): Promise<MarketItem[]> {
  if (market === 'crypto') return cryptoSearch(text)
  const q = text.trim()
  if (!q) return []
  if (market === 'cn') {
    try {
      return await sinaCnSearch(q)
    } catch {
      // Sina unreachable: fall back to Yahoo below.
    }
  }
  // Yahoo's search takes Latin text only: Chinese names are matched in the market's own list instead.
  if (/[\u3400-\u9fff]/.test(q)) {
    const items = await marketList(market)
    return items.filter((item) => item.name.includes(q))
  }
  const data = await json<{ quotes?: YahooQuote[] }>(
    `https://query2.finance.yahoo.com/v1/finance/search?${query({
      q,
      quotesCount: SEARCH_SIZE,
      newsCount: 0,
      listsCount: 0,
      enableFuzzyQuery: true,
      quotesQueryId: 'tss_match_phrase_query'
    })}`
  )
  const matches = (data.quotes ?? []).filter((quote) => quote.symbol && belongsTo(market, quote))
  if (!matches.length) return []
  try {
    const quotes = await fullQuotes(matches.map((quote) => quote.symbol ?? ''), chineseNames(market))
    const bySymbol = new Map(quotes.map((quote) => [quote.symbol, quote]))
    return matches.map((quote) => toItem(bySymbol.get(quote.symbol) ?? quote, chineseNames(market)))
  } catch {
    return matches.map((quote) => toItem(quote))
  }
}

/** Daily closes for the last `range` (1mo, 3mo, 6mo, 1y). */
export async function priceHistory(symbol: string, range = '3mo'): Promise<PricePoint[]> {
  if (isCryptoSymbol(symbol)) return cryptoHistory(symbol, range)
  const data = await json<{
    chart: { result?: { timestamp?: number[]; indicators: { quote: { close?: (number | null)[] }[] } }[] }
  }>(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${query({
      range,
      interval: '1d'
    })}`
  )
  const result = data.chart.result?.[0]
  const times = result?.timestamp ?? []
  const closes = result?.indicators.quote[0]?.close ?? []
  return times.flatMap((time, index) => {
    const close = closes[index]
    return typeof close === 'number' ? [{ time, close }] : []
  })
}
