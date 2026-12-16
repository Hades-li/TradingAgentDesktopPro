/**
 * A-share list and search from Sina Finance's public web endpoints (no key or sign-in). Sina reads Chinese
 * names and pinyin initials, which Yahoo's search does not. Symbols are returned in Yahoo's form
 * (600519.SS, 000001.SZ) so price history and the engine keep using Yahoo.
 */

import { session } from 'electron'
import type { MarketItem } from '@shared/protocol'

const LIST_SIZE = 50
const SEARCH_SIZE = 25
const REFERER = 'https://finance.sina.com.cn/'

interface NodeRow {
  symbol: string
  name: string
  trade: string
  pricechange: number | string
  changepercent: number | string
  settlement: string
  /** Total market value in units of 10,000 CNY. */
  mktcap: number | string
}

async function fetchSina(url: string): Promise<Response> {
  // Electron's fetch drops `referrer`; hq.sinajs.cn answers 403 without a Referer header.
  const response = await session.defaultSession.fetch(url, {
    headers: { Referer: REFERER },
    signal: AbortSignal.timeout(15_000)
  })
  if (!response.ok) throw new Error(`新浪行情服务返回 HTTP ${response.status}`)
  return response
}

async function gbkText(url: string): Promise<string> {
  const response = await fetchSina(url)
  return new TextDecoder('gbk').decode(await response.arrayBuffer())
}

const num = (value: unknown): number | null => {
  const parsed = Number(value)
  return value !== '' && value !== null && Number.isFinite(parsed) ? parsed : null
}

/** sh600519 → 600519.SS; only Shanghai and Shenzhen A-shares (60/68, 00/30), never indices or B-shares. */
function toYahoo(sinaSymbol: string): string | null {
  const match = /^(sh|sz)(\d{6})$/.exec(sinaSymbol)
  if (!match) return null
  const board = match[1]
  const code = match[2] ?? ''
  if (board === 'sh' && /^6[08]/.test(code)) return `${code}.SS`
  if (board === 'sz' && /^(00|30)/.test(code)) return `${code}.SZ`
  return null
}

const exchangeOf = (symbol: string): string => (symbol.endsWith('.SS') ? '上交所' : '深交所')

/** The largest A-shares by total market value. */
export async function sinaCnList(): Promise<MarketItem[]> {
  const response = await fetchSina(
    `https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData?page=1&num=${LIST_SIZE}&sort=mktcap&asc=0&node=hs_a`
  )
  const rows = (await response.json()) as NodeRow[] | null
  return (rows ?? []).flatMap((row) => {
    const symbol = toYahoo(row.symbol)
    if (!symbol) return []
    const trade = num(row.trade)
    // A suspended stock trades at 0: show its last close instead.
    const suspended = !trade
    const cap = num(row.mktcap)
    return [
      {
        symbol,
        name: row.name,
        exchange: exchangeOf(symbol),
        currency: 'CNY',
        price: suspended ? num(row.settlement) : trade,
        change: suspended ? 0 : num(row.pricechange),
        changePercent: suspended ? 0 : num(row.changepercent),
        marketCap: cap === null ? null : cap * 10_000
      }
    ]
  })
}

/** Live quotes from hq.sinajs.cn, keyed by Yahoo symbol. */
async function quotes(symbols: string[]): Promise<Map<string, Partial<MarketItem>>> {
  const sina = symbols.map((symbol) => `${symbol.endsWith('.SS') ? 'sh' : 'sz'}${symbol.slice(0, 6)}`)
  const text = await gbkText(`https://hq.sinajs.cn/list=${sina.join(',')}`)
  const result = new Map<string, Partial<MarketItem>>()
  for (const match of text.matchAll(/hq_str_(\w+)="([^"]*)"/g)) {
    const symbol = toYahoo(match[1] ?? '')
    const fields = (match[2] ?? '').split(',')
    if (!symbol || fields.length < 4) continue
    const prevClose = num(fields[2])
    const last = num(fields[3])
    const price = last || prevClose
    const change = last && prevClose ? last - prevClose : 0
    result.set(symbol, {
      name: fields[0] ?? '',
      price,
      change,
      changePercent: last && prevClose ? (change / prevClose) * 100 : 0
    })
  }
  return result
}

/** A-shares matching a Chinese name, pinyin initials (gzmt) or code, with live prices. */
export async function sinaCnSearch(text: string): Promise<MarketItem[]> {
  const key = text.trim().replace(/\.(SS|SZ)$/i, '')
  if (!key) return []
  const body = await gbkText(`https://suggest3.sinajs.cn/suggest/type=11&key=${encodeURIComponent(key)}&name=s`)
  const list = /"([^"]*)"/.exec(body)?.[1] ?? ''
  const seen = new Set<string>()
  const matches: { symbol: string; name: string }[] = []
  for (const entry of list.split(';')) {
    // name,type,code,sinaSymbol,shortName,,displayName,...
    const fields = entry.split(',')
    const symbol = toYahoo(fields[3] ?? '')
    if (!symbol || seen.has(symbol)) continue
    seen.add(symbol)
    matches.push({ symbol, name: fields[6] || fields[4] || fields[0] || symbol })
    if (matches.length >= SEARCH_SIZE) break
  }
  if (!matches.length) return []
  const live = await quotes(matches.map((match) => match.symbol)).catch(() => new Map<string, Partial<MarketItem>>())
  return matches.map(({ symbol, name }) => {
    const quote = live.get(symbol)
    return {
      symbol,
      name: quote?.name || name,
      exchange: exchangeOf(symbol),
      currency: 'CNY',
      price: quote?.price ?? null,
      change: quote?.change ?? null,
      changePercent: quote?.changePercent ?? null,
      marketCap: null
    }
  })
}
