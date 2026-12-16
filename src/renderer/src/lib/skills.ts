/**
 * The engine's built-in skills as the window offers them, and how a question names one. The engine
 * picks its skill from the question; naming it there (`【技术分析 · technical-analysis】…`) is how
 * a button steers it.
 */

import type { MarketItem, MarketKey } from '@shared/protocol'

/** What a skill is asked about: one instrument, a topic (a sector, a view), several instruments, or nothing. */
export type SkillInput = 'one' | 'topic' | 'many' | 'none'

export interface SkillDef {
  id: string
  label: string
  input: SkillInput
  /** What the input box asks for once the skill is picked. */
  placeholder: string
  hint: string
}

const ONE = '输入标的，如 AAPL、英伟达、0700.HK、BTC'

export const SKILLS: SkillDef[] = [
  { id: 'full-analysis', label: '全面分析', input: 'one', placeholder: ONE, hint: '四位专家分工，给出观点与评级' },
  { id: 'dcf-valuation', label: 'DCF 估值', input: 'one', placeholder: ONE, hint: '现金流折现估值，附敏感性表' },
  { id: 'technical-analysis', label: '技术分析', input: 'one', placeholder: ONE, hint: '趋势、动量、支撑与阻力' },
  { id: 'risk-assessment', label: '风险评估', input: 'one', placeholder: ONE, hint: '波动、回撤、VaR 与财务健康' },
  { id: 'earnings-review', label: '财报复盘', input: 'one', placeholder: ONE, hint: '最新一季的业绩、利润率和现金流' },
  { id: 'company-snapshot', label: '公司速览', input: 'one', placeholder: ONE, hint: '价格、估值、分析师观点、下次财报日' },
  { id: 'earnings-preview', label: '财报前瞻', input: 'one', placeholder: ONE, hint: '下次财报的市场预期与看点' },
  { id: 'filing-review', label: '年报季报解读', input: 'one', placeholder: ONE, hint: '风险因素与管理层讨论的变化（美股）' },
  { id: 'relative-valuation', label: '同业估值', input: 'one', placeholder: ONE, hint: '和同行比较市盈率、市净率等' },
  { id: 'scenario-analysis', label: '情景分析', input: 'one', placeholder: ONE, hint: '乐观、中性、悲观三种情形' },
  { id: 'thesis-review', label: '观点压力测试', input: 'topic', placeholder: '写下标的和你的观点，如：英伟达未来一年会跑赢大盘', hint: '唱反调、事前复盘、对比市场共识' },
  { id: 'market-brief', label: '每日市场简报', input: 'none', placeholder: '可补充关注点（可留空）', hint: '最新交易日的涨跌与原因' },
  { id: 'macro-outlook', label: '宏观展望', input: 'none', placeholder: '可补充关注点（可留空）', hint: '增长、通胀、美联储、收益率曲线' },
  { id: 'sector-review', label: '行业回顾', input: 'topic', placeholder: '输入行业，如 半导体、银行、能源', hint: '行业轮动、龙头和落后者（美股）' },
  { id: 'performance-comparison', label: '多标的对比', input: 'many', placeholder: '输入 2 到 5 个标的，用逗号分开，如 AAPL, MSFT, NVDA', hint: '收益、波动、回撤并排比较' },
  { id: 'portfolio-review', label: '组合体检', input: 'many', placeholder: '输入持仓和权重，如 AAPL 40%, MSFT 30%, BTC 30%', hint: '集中度、相关性、组合风险' }
]

/** The skills shown on the analysis page without opening "more". */
export const PINNED = ['full-analysis', 'dcf-valuation', 'technical-analysis', 'risk-assessment', 'earnings-review']

export function skillOf(id: string): SkillDef | undefined {
  return SKILLS.find((skill) => skill.id === id)
}

/** The question that asks the engine to follow `skill`, about `text` (what the user typed, possibly empty). */
export function skillQuestion(skill: SkillDef, text: string): string {
  return skillsQuestion([skill], text)
}

/** The question that asks the engine to follow every one of `skills`, in order, about `text`. */
export function skillsQuestion(skills: SkillDef[], text: string): string {
  const body = text.trim()
  const tags = skills.map((skill) => `【${skill.label} · ${skill.id}】`).join('')
  return `${tags}${body || (skills.every((skill) => skill.input === 'none') ? '最新情况' : '')}`
}

/**
 * A markets-page symbol as the engine names it: Yahoo spells Hong Kong and A shares with a suffix
 * (0700.HK, 600519.SS), the engine by exchange (XHKG:0700, XSHG:600519); a crypto pair is a typed key
 * (crypto:BTC-USDT).
 */
export function engineSymbol(item: Pick<MarketItem, 'symbol'>, market: MarketKey): string {
  const symbol = item.symbol.toUpperCase()
  if (market === 'crypto') return `crypto:${symbol}`
  if (market === 'hk' && symbol.endsWith('.HK')) return `XHKG:${symbol.slice(0, -3)}`
  if (market === 'cn' && symbol.endsWith('.SS')) return `XSHG:${symbol.slice(0, -3)}`
  if (market === 'cn' && symbol.endsWith('.SZ')) return `XSHE:${symbol.slice(0, -3)}`
  return symbol
}

/** The instrument as a skill question names it: its name and the engine's symbol. */
export function target(item: Pick<MarketItem, 'symbol' | 'name'>, market: MarketKey): string {
  return `${item.name}（${engineSymbol(item, market)}）`
}

/** A question as the window shows it: the skills by their Chinese names only (【技术分析 + 风险评估】). */
export function shownQuestion(text: string): string {
  const tags = /^(?:【[^】·]+? · [a-z-]+】)+/.exec(text)?.[0]
  if (!tags) return text
  const labels = [...tags.matchAll(/【([^】·]+?) · [a-z-]+】/g)].map((match) => match[1])
  return `【${labels.join(' + ')}】${text.slice(tags.length)}`
}
