<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RefreshCw, Search, Sparkles } from 'lucide-vue-next'
import type { MarketItem, MarketKey, PricePoint } from '@shared/protocol'
import { compact, percent, price } from '../lib/format'
import { message, newChat, store } from '../lib/store'

const tabs: { key: MarketKey; label: string }[] = [
  { key: 'crypto', label: '数字货币' },
  { key: 'us', label: '美股' },
  { key: 'hk', label: '港股' },
  { key: 'cn', label: 'A股' }
]

const market = ref<MarketKey>('crypto')
const items = ref<MarketItem[]>([])
const loading = ref(false)
const error = ref('')
const query = ref('')
const searching = ref(false)
const selected = ref<MarketItem | null>(null)
const history = ref<PricePoint[]>([])
let searchTimer: ReturnType<typeof setTimeout> | undefined
let requestId = 0

async function load(fresh = false): Promise<void> {
  const id = ++requestId
  loading.value = true
  error.value = ''
  try {
    const list = query.value.trim()
      ? await window.api.market.search(market.value, query.value)
      : await window.api.market.list(market.value, fresh)
    if (id === requestId) items.value = list
  } catch (err) {
    if (id === requestId) {
      items.value = []
      error.value = message(err)
    }
  } finally {
    if (id === requestId) {
      loading.value = false
      searching.value = false
    }
  }
}

watch(market, () => {
  selected.value = null
  void load()
})
watch(query, () => {
  searching.value = true
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => void load(), 350)
})

async function pick(item: MarketItem): Promise<void> {
  selected.value = item
  history.value = []
  history.value = await window.api.market.history(item.symbol, '3mo').catch(() => [])
}

function analyse(item: MarketItem): void {
  if (store.busy) return
  newChat()
  store.draft = `分析一下 ${item.name}（${item.symbol}）：基本面、近期走势和主要风险`
  store.page = 'analysis'
}

const chart = computed(() => {
  const points = history.value
  if (points.length < 2) return null
  const closes = points.map((p) => p.close)
  const min = Math.min(...closes)
  const max = Math.max(...closes)
  const span = max - min || 1
  const line = closes
    .map((close, i) => `${((i / (closes.length - 1)) * 100).toFixed(2)},${(38 - ((close - min) / span) * 36).toFixed(2)}`)
    .join(' ')
  const up = (closes.at(-1) ?? 0) >= (closes[0] ?? 0)
  return { line, up, change: ((closes.at(-1)! - closes[0]!) / closes[0]!) * 100 }
})

const tone = (value: number | null): string => (value === null || value === 0 ? 'text-muted' : value > 0 ? 'text-up' : 'text-down')

onMounted(() => void load())
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <header class="drag flex h-14 shrink-0 items-center gap-4 border-b border-line px-6">
      <div class="no-drag flex rounded-md bg-panel p-0.5 text-sm">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          class="rounded px-3 py-1 transition-colors"
          :class="market === tab.key ? 'bg-raised text-text' : 'text-muted hover:text-text'"
          @click="market = tab.key"
        >
          {{ tab.label }}
        </button>
      </div>
      <div class="no-drag relative ml-auto w-72">
        <Search :size="14" class="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input v-model="query" class="field py-1.5 pl-8" placeholder="搜索代码或名称，如 AAPL、腾讯、600519" />
      </div>
      <button class="no-drag btn-ghost" title="刷新" :disabled="loading" @click="load(true)">
        <RefreshCw :size="14" :class="loading ? 'animate-spin' : ''" />
      </button>
    </header>

    <div class="flex min-h-0 flex-1">
      <div class="min-h-0 flex-1 overflow-y-auto">
        <table class="w-full text-sm">
          <thead class="sticky top-0 bg-bg text-xs text-muted">
            <tr class="border-b border-line">
              <th class="px-6 py-2 text-left font-normal">名称</th>
              <th class="px-3 py-2 text-right font-normal">价格</th>
              <th class="px-3 py-2 text-right font-normal">涨跌幅</th>
              <th class="px-6 py-2 text-right font-normal">市值</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="item in items"
              :key="item.symbol"
              class="cursor-pointer border-b border-line/50 transition-colors"
              :class="selected?.symbol === item.symbol ? 'bg-raised' : 'hover:bg-panel'"
              @click="pick(item)"
            >
              <td class="px-6 py-2.5">
                <div class="truncate">{{ item.name }}</div>
                <div class="text-xs text-muted">{{ item.symbol }}<template v-if="item.exchange"> · {{ item.exchange }}</template></div>
              </td>
              <td class="num px-3 py-2.5 text-right">{{ price(item.price, item.currency) }}</td>
              <td class="num px-3 py-2.5 text-right" :class="tone(item.changePercent)">{{ percent(item.changePercent) }}</td>
              <td class="num px-6 py-2.5 text-right text-muted">{{ compact(item.marketCap, item.currency) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="error" class="px-6 py-6 text-sm text-down">{{ error }}</p>
        <p v-else-if="!loading && !searching && !items.length" class="px-6 py-6 text-sm text-muted">
          {{ query.trim() ? '没有找到匹配的标的' : '暂无数据' }}
        </p>
        <p v-else-if="loading && !items.length" class="px-6 py-6 text-sm text-muted">加载中…</p>
      </div>

      <aside v-if="selected" class="w-80 shrink-0 border-l border-line bg-panel p-5">
        <div class="text-lg font-semibold">{{ selected.name }}</div>
        <div class="text-xs text-muted">{{ selected.symbol }}<template v-if="selected.exchange"> · {{ selected.exchange }}</template></div>
        <div class="num mt-4 text-2xl">{{ price(selected.price, selected.currency) }}</div>
        <div class="num text-sm" :class="tone(selected.changePercent)">{{ percent(selected.changePercent) }} 今日</div>

        <div class="mt-5">
          <div class="mb-1 flex justify-between text-xs text-muted">
            <span>近 3 个月</span>
            <span v-if="chart" class="num" :class="chart.up ? 'text-up' : 'text-down'">{{ percent(chart.change) }}</span>
          </div>
          <svg v-if="chart" viewBox="0 0 100 40" preserveAspectRatio="none" class="h-28 w-full">
            <polyline :points="chart.line" fill="none" :stroke="chart.up ? '#22c55e' : '#ef4444'" stroke-width="1.2" vector-effect="non-scaling-stroke" />
          </svg>
          <div v-else class="flex h-28 items-center justify-center text-xs text-muted">走势加载中…</div>
        </div>

        <dl class="mt-4 space-y-1.5 text-sm">
          <div class="flex justify-between"><dt class="text-muted">市值</dt><dd class="num">{{ compact(selected.marketCap, selected.currency) }}</dd></div>
          <div class="flex justify-between"><dt class="text-muted">货币</dt><dd>{{ selected.currency ?? '—' }}</dd></div>
        </dl>

        <button
          class="btn-primary mt-6 w-full justify-center disabled:opacity-50"
          :disabled="store.busy"
          :title="store.busy ? '有分析正在进行，结束后再开新的分析' : ''"
          @click="analyse(selected)"
        >
          <Sparkles :size="14" />AI 分析
        </button>
      </aside>
    </div>
  </div>
</template>
