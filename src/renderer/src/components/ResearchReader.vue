<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Copy, FileDown, FileText, Languages, Loader2, Square, X } from 'lucide-vue-next'
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { renderMarkdown } from '../lib/format'
import { research, STANCE_LABELS, stopRun, stopTranslate, translate } from '../lib/research'

const open = computed({
  get: () => research.open !== null,
  set: (value) => {
    if (!value) research.open = null
  }
})

const report = computed(() => research.open)
const writing = computed(() => Boolean(research.run && report.value?.kind === 'run' && !report.value.complete))
const translatingThis = computed(() => Boolean(research.translating))
const text = computed(() => {
  const value = report.value
  if (!value) return ''
  if (research.chinese) return research.translating?.text || value.translated || ''
  return value.report
})
const html = computed(() => renderMarkdown(text.value))

const stanceTone = computed(() => {
  const stance = report.value?.stance
  return stance === 'positive' ? 'bg-up/15 text-up' : stance === 'negative' ? 'bg-down/15 text-down' : 'bg-raised text-muted'
})

const when = computed(() => {
  const value = report.value
  const time = value?.generatedAt ? new Date(value.generatedAt) : null
  return time ? time.toLocaleString('zh-CN', { hour12: false }) : value?.dataSession ?? ''
})

const progress = computed(() => {
  const run = research.run
  if (!run) return ''
  if (run.phase === 'writing') return run.text ? '正在撰写研报…' : '资料已齐，正在思考…'
  return run.total ? `正在收集资料 ${run.step}/${run.total}` : run.step ? '正在收集资料…' : '正在启动…'
})

const copied = ref(false)

function title(): string {
  const value = report.value!
  return `${value.name}（${value.symbol}）Tauric 官方研报`
}

async function copy(): Promise<void> {
  await navigator.clipboard.writeText(text.value)
  copied.value = true
  setTimeout(() => (copied.value = false), 1500)
}

async function exportAs(format: 'pdf' | 'md'): Promise<void> {
  const value = report.value!
  const stance = value.stance ? `立场：${STANCE_LABELS[value.stance]}` : ''
  const markdown = `# ${title()}\n\n${[stance, when.value].filter(Boolean).join(' · ')}\n\n${text.value}\n`
  await window.api.report.export({
    format,
    title: title(),
    markdown,
    html: `${renderMarkdown(markdown)}<p class="meta">Tauric Research · TradingAgents · 仅供研究参考，不构成投资建议</p>`
  })
}

function toggleLanguage(chinese: boolean): void {
  if (chinese && !report.value?.translated && !research.translating) void translate()
  else research.chinese = chinese
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-black/60" />
      <DialogContent
        v-if="report"
        class="fixed inset-6 z-50 mx-auto flex max-w-4xl flex-col overflow-hidden rounded-xl border border-line bg-bg shadow-2xl outline-none"
        @interact-outside.prevent
      >
        <header class="flex shrink-0 items-center gap-3 border-b border-line px-5 py-3">
          <div class="min-w-0">
            <DialogTitle class="truncate font-semibold">{{ report.name }} <span class="text-sm font-normal text-muted">{{ report.symbol }}</span></DialogTitle>
            <DialogDescription class="text-xs text-muted">
              Tauric 官方研报 · {{ report.kind === 'shared' ? '每日共享版' : '自己生成' }}<template v-if="when"> · {{ when }}</template>
            </DialogDescription>
          </div>
          <span v-if="report.stance" class="shrink-0 rounded px-2 py-0.5 text-xs" :class="stanceTone">
            {{ STANCE_LABELS[report.stance] }}
          </span>
          <div class="ml-auto flex shrink-0 items-center gap-1">
            <div v-if="report.complete" class="mr-2 flex rounded-md bg-panel p-0.5 text-xs">
              <button class="rounded px-2.5 py-1" :class="!research.chinese ? 'bg-raised text-text' : 'text-muted hover:text-text'" @click="toggleLanguage(false)">英文原文</button>
              <button class="flex items-center gap-1 rounded px-2.5 py-1" :class="research.chinese ? 'bg-raised text-text' : 'text-muted hover:text-text'" @click="toggleLanguage(true)">
                <Languages :size="12" />中文
              </button>
            </div>
            <DialogClose class="btn-ghost" title="关闭"><X :size="16" /></DialogClose>
          </div>
        </header>

        <div v-if="writing || translatingThis" class="flex shrink-0 items-center gap-2 border-b border-line bg-panel px-5 py-2 text-xs text-muted">
          <Loader2 :size="13" class="animate-spin text-accent" />
          <template v-if="writing">
            {{ progress }}
            <span class="text-muted/70">（通常需要几分钟，可以关掉窗口，生成不会中断）</span>
            <button class="btn-ghost ml-auto py-0.5 text-xs" :disabled="research.run?.stopping" @click="stopRun">
              <Square :size="11" />{{ research.run?.stopping ? '正在停止…' : '停止' }}
            </button>
          </template>
          <template v-else>
            正在用你的模型翻译成中文…
            <button class="btn-ghost ml-auto py-0.5 text-xs" @click="stopTranslate"><Square :size="11" />停止</button>
          </template>
        </div>

        <p v-if="research.error" class="shrink-0 border-b border-line bg-down/10 px-5 py-2 text-xs text-down">{{ research.error }}</p>

        <div class="selectable min-h-0 flex-1 overflow-y-auto px-8 py-6">
          <article v-if="text" class="prose prose-sm mx-auto max-w-3xl" v-html="html" />
          <p v-else-if="writing" class="pt-16 text-center text-sm text-muted">研报开始撰写后，内容会在这里逐段出现。</p>
          <p v-else-if="research.chinese" class="pt-16 text-center text-sm text-muted">等待翻译…</p>
          <p v-else class="pt-16 text-center text-sm text-muted">没有内容</p>
        </div>

        <footer v-if="report.complete && text" class="flex shrink-0 items-center gap-1 border-t border-line px-5 py-2">
          <span class="text-xs text-muted">仅供研究参考，不构成投资建议</span>
          <div class="ml-auto flex gap-1">
            <button class="btn-ghost text-xs" @click="copy"><component :is="copied ? Check : Copy" :size="13" />{{ copied ? '已复制' : '复制' }}</button>
            <button class="btn-ghost text-xs" :disabled="translatingThis" @click="exportAs('pdf')"><FileDown :size="13" />PDF</button>
            <button class="btn-ghost text-xs" :disabled="translatingThis" @click="exportAs('md')"><FileText :size="13" />Markdown</button>
          </div>
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
