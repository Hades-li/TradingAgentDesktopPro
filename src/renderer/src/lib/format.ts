import DOMPurify from 'dompurify'
import { marked } from 'marked'

marked.setOptions({ gfm: true, breaks: false })

export function renderMarkdown(text: string): string {
  return DOMPurify.sanitize(marked.parse(text, { async: false }))
}

function safe(options: Intl.NumberFormatOptions, value: number): string {
  try {
    return new Intl.NumberFormat('zh-CN', options).format(value)
  } catch {
    const { style: _s, currency: _c, ...rest } = options
    return new Intl.NumberFormat('zh-CN', rest).format(value)
  }
}

export function price(value: number | null, currency?: string | null): string {
  if (value === null) return '—'
  const digits: Intl.NumberFormatOptions =
    Math.abs(value) < 1 ? { maximumSignificantDigits: 4 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }
  return safe({ ...(currency ? { style: 'currency', currency } : {}), ...digits }, value)
}

export function percent(value: number | null): string {
  if (value === null) return '—'
  return safe({ style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' }, value / 100)
}

export function compact(value: number | null, currency?: string | null): string {
  if (value === null) return '—'
  return safe({ ...(currency ? { style: 'currency', currency } : {}), notation: 'compact', maximumFractionDigits: 2 }, value)
}

export function since(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.round(hours / 24)
  if (days < 30) return `${days} 天前`
  return new Date(iso).toLocaleDateString('zh-CN')
}

export function seconds(ms?: number): string {
  if (!ms) return ''
  const s = Math.round(ms / 1000)
  return s < 60 ? `${s} 秒` : `${Math.floor(s / 60)} 分 ${s % 60} 秒`
}
