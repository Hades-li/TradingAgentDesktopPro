<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Activity, BookOpen, FilePen, Loader2, RefreshCw, Search, ShieldAlert, Sparkles } from 'lucide-vue-next'
import type { MarketItem, MarketKey, PricePoint } from '@shared/protocol'
import { compact, percent, price } from '../lib/format'
import UiTip from '../components/ui/UiTip.vue'
import { openSaved, openShared, refreshCredits, research, startRun, tauricSymbol } from '../lib/research'
import { skillOf, skillQuestion, target } from '../lib/skills'
import { ask, message, newChat, store } from '../lib/store'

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
  store.draft = { text: target(item, market.value), skill: 'full-analysis' }
  store.page = 'analysis'
}

/** Run one skill on the instrument at once, in a new chat. */
function runSkill(item: MarketItem, id: string): void {
  const skill = skillOf(id)
  if (store.busy || !skill) return
  newChat()
  void ask(skillQuestion(skill, target(item, market.value)))
}

const SHARED_TIP = [
  'Tauric 每天为热门美股写的研报，所有用户共用一份。',
  '每次读取消耗 1 个数据点数（每日额度 3000）。读过的会保存在本机，再次打开不收费。',
  '没有收录的标的会提示“没有研报”。'
]
const RUN_TIP = [
  '由 Tauric 的研究模型针对这只股票重新撰写一份完整研报，需要几分钟。',
  '开始时先预扣约 5000 个 AI 点数，写完按实际用量结算（实测一份约 1700 点）。标准档每天 7000 点。',
  '中途停止只按已用部分收费。翻译成中文用的是你自己的模型，不耗 Tauric 点数。'
]

const isCrypto = computed(() => market.value === 'crypto')
const sizeLabel = computed(() => (isCrypto.value ? '24h 成交额' : '市值'))
const size = (item: MarketItem): string =>
  isCrypto.value ? compact(item.volume ?? null, item.currency) : compact(item.marketCap, item.currency)
const placeholder = computed(() =>
  isCrypto.value ? '搜索币种，如 BTC、ETH、SOL' : '搜索代码或名称，如 AAPL、腾讯、600519'
)

const showResearch = computed(() => market.value === 'us' && selected.value !== null)
const runningHere = computed(() => research.run !== null && selected.value !== null && research.run.symbol === tauricSymbol(selected.value.symbol))
const runLeft = computed(() => research.credits?.ai?.left ?? null)
const kept = ref({ shared: false, run: false })

watch(selected, async (item) => {
  kept.value = { shared: false, run: false }
  if (!item || market.value !== 'us') return
  if (!research.credits) void refreshCredits()
  const [shared, run] = await Promise.all([
    window.api.research.saved(item.symbol, 'shared'),
    window.api.research.saved(item.symbol, 'run')
  ])
  if (selected.value === item) kept.value = { shared: Boolean(shared), run: Boolean(run) }
})

async function readShared(item: MarketItem, fresh = false): Promise<void> {
  if (!fresh && (await openSaved(item.symbol, 'shared'))) return
  await openShared(item.symbol, item.name)
  if (research.open?.kind === 'shared') kept.value.shared = true
}

async function readRun(item: MarketItem): Promise<void> {
  if (runningHere.value) {
    research.open = { symbol: tauricSymbol(item.symbol), name: item.name, kind: 'run', stance: null, report: research.run!.text, generatedAt: null, dataSession: null, complete: false }
    return
  }
  await openSaved(item.symbol, 'run')
}

function generate(item: MarketItem): void {
  const left = runLeft.value
  const warn = left !== null && left < 5300 ? `\n\n今天只剩 ${Math.floor(left)} 个 AI 点数，可能不够开始一份（需先预扣约 5000 点）。` : ''
  if (!window.confirm(`为 ${item.name}（${item.symbol}）生成一份新的 Tauric 官方研报？\n\n会先预扣约 5000 个 AI 点数，写完按实际用量结算（实测约 1700 点），需要五六分钟。${warn}`)) return
  void startRun(item.symbol, item.name).then(() => {
    if (!research.error) kept.value.run = true
  })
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
        <input v-model="query" class="field py-1.5 pl-8" :placeholder="placeholder" />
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
              <th class="px-6 py-2 text-right font-normal">{{ sizeLabel }}</th>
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
              <td class="num px-6 py-2.5 text-right text-muted">{{ size(item) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="error" class="px-6 py-6 text-sm text-down">{{ error }}</p>
        <p v-else-if="!loading && !searching && !items.length" class="px-6 py-6 text-sm text-muted">
          {{ query.trim() ? '没有找到匹配的标的' : '暂无数据' }}
        </p>
        <p v-else-if="loading && !items.length" class="px-6 py-6 text-sm text-muted">加载中…</p>
      </div>

      <aside v-if="selected" class="w-80 shrink-0 overflow-y-auto border-l border-line bg-panel p-5">
        <div class="text-lg font-semibold">{{ selected.name }}</div>
        <div class="text-xs text-muted">{{ selected.symbol }}<template v-if="selected.exchange"> · {{ selected.exchange }}</template></div>
        <div class="num mt-4 text-2xl">{{ price(selected.price, selected.currency) }}</div>
        <div class="num text-sm" :class="tone(selected.changePercent)">{{ percent(selected.changePercent) }} {{ isCrypto ? '24h' : '今日' }}</div>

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
          <div class="flex justify-between"><dt class="text-muted">{{ sizeLabel }}</dt><dd class="num">{{ size(selected) }}</dd></div>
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
        <div class="mt-2 grid grid-cols-2 gap-2">
          <button
            class="btn-line justify-center"
            :disabled="store.busy"
            title="趋势、动量、支撑与阻力"
            @click="runSkill(selected, 'technical-analysis')"
          >
            <Activity :size="14" />技术分析
          </button>
          <button
            class="btn-line justify-center"
            :disabled="store.busy"
            title="波动、回撤、VaR 与财务健康"
            @click="runSkill(selected, 'risk-assessment')"
          >
            <ShieldAlert :size="14" />风险评估
          </button>
        </div>

        <section v-if="showResearch" class="mt-6 border-t border-line pt-4">
          <div class="flex items-center justify-between">
            <h3 class="text-sm font-medium">Tauric 官方研报</h3>
            <span v-if="runLeft !== null" class="num text-xs text-muted" title="今天剩余的 Tauric AI 点数">AI 点数 {{ Math.floor(runLeft) }}</span>
          </div>
          <div class="mt-2 space-y-2">
            <div class="flex items-center gap-2">
              <button class="btn-line flex-1 justify-center" :disabled="research.loading" @click="readShared(selected)">
                <component :is="research.loading ? Loader2 : BookOpen" :size="14" :class="research.loading ? 'animate-spin' : ''" />
                {{ kept.shared ? '查看今日研报' : '读取今日研报' }}
              </button>
              <UiTip title="消耗 1 个 Tauric 数据点数" :lines="SHARED_TIP" />
            </div>
            <button v-if="kept.shared" class="w-full text-left text-xs text-muted hover:text-accent" :disabled="research.loading" @click="readShared(selected, true)">
              重新读取最新版（1 个数据点数）
            </button>
            <div class="flex items-center gap-2">
              <button
                v-if="runningHere"
                class="btn-line flex-1 justify-center text-accent"
                @click="readRun(selected)"
              >
                <Loader2 :size="14" class="animate-spin" />生成中，点击查看
              </button>
              <button
                v-else
                class="btn-line flex-1 justify-center"
                :disabled="research.run !== null"
                :title="research.run ? `正在为 ${research.run.name} 生成研报，一次只能生成一份` : ''"
                @click="generate(selected)"
              >
                <FilePen :size="14" />生成新研报
              </button>
              <UiTip title="消耗 Tauric AI 点数（约 1700，预扣 5000）" :lines="RUN_TIP" />
            </div>
            <button v-if="kept.run && !runningHere" class="w-full text-left text-xs text-muted hover:text-accent" @click="readRun(selected)">
              查看上次生成的研报
            </button>
          </div>
          <p v-if="research.error && !research.open" class="mt-2 text-xs text-down">{{ research.error }}</p>
        </section>
      </aside>
    </div>
  </div>
</template>
