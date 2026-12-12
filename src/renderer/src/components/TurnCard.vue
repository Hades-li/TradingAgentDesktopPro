<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, ChevronRight, CircleAlert, Copy, FileDown, FileText, Loader2, Play } from 'lucide-vue-next'
import type { TurnView } from '../lib/transcript'
import { sourceLine } from '../lib/transcript'
import { renderMarkdown, seconds } from '../lib/format'
import { shownQuestion } from '../lib/skills'
import { ask, store } from '../lib/store'

const props = defineProps<{ turn: TurnView; last: boolean }>()

const showSteps = ref(false)
const copied = ref(false)
const choices = ref<Record<number, string>>({})
const own = ref<Record<number, string>>({})
const planChange = ref('')

const html = computed(() => renderMarkdown(props.turn.answer))
const question = computed(() =>
  props.turn.question === 'Carry out the plan.' ? '按计划执行' : shownQuestion(props.turn.question)
)
const running = computed(() => props.turn.status === 'running')
const toolCount = computed(() => props.turn.agents.reduce((sum, agent) => sum + agent.tools.length, 0))
const activeLine = computed(() => {
  for (const agent of [...props.turn.agents].reverse()) {
    const tool = [...agent.tools].reverse().find((item) => item.status === 'running')
    if (tool) return `${agent.label}：${tool.label || tool.name}`
    if (agent.status === 'running' && agent.agent !== 'main') return `${agent.label} 工作中`
  }
  return props.turn.answer ? '撰写结论' : '思考中'
})
const canAnswer = computed(() => props.last && !store.busy && props.turn.status === 'done')

function reply(): void {
  const lines = props.turn.asked.map((question, index) => {
    const text = own.value[index]?.trim() || choices.value[index] || ''
    return `${question.header}: ${text}`
  })
  void ask(lines.join('\n'))
}
const allAnswered = computed(() =>
  props.turn.asked.every((_, index) => own.value[index]?.trim() || choices.value[index])
)

function runPlan(): void {
  store.mode = 'auto'
  void ask('Carry out the plan.', 'auto')
}
function revisePlan(): void {
  if (planChange.value.trim()) void ask(planChange.value, 'plan')
}

function markdown(): string {
  const sources = props.turn.sources.map((source) => `[${source.n}] ${sourceLine(source)}`).join('\n')
  return `# ${props.turn.question}\n\n${props.turn.answer}\n${sources ? `\n## 来源\n\n${sources}\n` : ''}`
}

async function copy(): Promise<void> {
  await navigator.clipboard.writeText(props.turn.answer)
  copied.value = true
  setTimeout(() => (copied.value = false), 1500)
}

async function exportAs(format: 'pdf' | 'md'): Promise<void> {
  const text = markdown()
  const date = new Date().toLocaleString('zh-CN')
  await window.api.report.export({
    format,
    title: props.turn.question,
    markdown: text,
    html: `${renderMarkdown(text)}<p class="meta">TradingAgents · ${date} · 仅供研究参考，不构成投资建议</p>`
  })
}

const statusIcon = (status: string) => (status === 'running' ? Loader2 : status === 'failed' ? CircleAlert : Check)
</script>

<template>
  <section class="space-y-4">
    <!-- question -->
    <div class="flex justify-end">
      <div class="selectable max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-raised px-4 py-2.5 text-sm">
        {{ question }}
      </div>
    </div>

    <!-- progress -->
    <div v-if="turn.agents.length || running" class="rounded-lg border border-line bg-panel/60">
      <button class="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-muted hover:text-text" @click="showSteps = !showSteps">
        <ChevronRight :size="14" class="transition-transform" :class="showSteps ? 'rotate-90' : ''" />
        <Loader2 v-if="running" :size="13" class="animate-spin text-accent" />
        <span v-if="running" class="truncate">{{ activeLine }}</span>
        <span v-else>
          {{ turn.agents.filter((a) => a.agent !== 'main').length }} 位专家 · {{ toolCount }} 次数据调用
          <template v-if="turn.durationMs"> · 用时 {{ seconds(turn.durationMs) }}</template>
        </span>
      </button>
      <div v-if="showSteps" class="space-y-3 border-t border-line px-4 py-3">
        <div v-for="agent in turn.agents" :key="agent.run">
          <div class="flex items-center gap-2 text-xs font-medium">
            <component :is="statusIcon(agent.status)" :size="13" :class="[agent.status === 'running' ? 'animate-spin text-accent' : agent.status === 'failed' ? 'text-down' : 'text-up']" />
            {{ agent.label }}
          </div>
          <ul class="mt-1 space-y-0.5 pl-5">
            <li v-for="tool in agent.tools" :key="tool.call" class="flex gap-2 text-xs text-muted">
              <span :class="tool.status === 'failed' ? 'text-down' : ''">{{ tool.status === 'running' ? '…' : tool.status === 'failed' ? '×' : '·' }}</span>
              <span class="font-mono text-text/70">{{ tool.name }}</span>
              <span class="truncate">{{ tool.label }}</span>
            </li>
          </ul>
        </div>
      </div>
    </div>

    <!-- plan -->
    <div v-if="turn.plan.length" class="rounded-lg border border-line bg-panel/60 px-4 py-3">
      <div class="mb-2 text-xs text-muted">研究计划</div>
      <ol class="space-y-1 text-sm">
        <li v-for="(step, index) in turn.plan" :key="index" class="flex gap-2" :class="step.status === 'skipped' ? 'text-muted line-through' : ''">
          <span class="w-4 shrink-0 text-xs leading-5" :class="step.status === 'done' ? 'text-up' : step.status === 'active' ? 'text-accent' : 'text-muted'">
            {{ step.status === 'done' ? '✓' : step.status === 'active' ? '▸' : index + 1 }}
          </span>
          <span>{{ step.text }}</span>
        </li>
      </ol>
      <div v-if="turn.planProposed && canAnswer" class="mt-3 flex gap-2">
        <button class="btn-primary" @click="runPlan"><Play :size="14" />执行计划</button>
        <input v-model="planChange" class="field flex-1" placeholder="或输入修改意见，回车重新规划" @keydown.enter="revisePlan" />
      </div>
    </div>

    <!-- answer -->
    <article v-if="turn.answer" class="prose prose-sm max-w-none" v-html="html" />

    <!-- questions asked back -->
    <div v-if="turn.asked.length && canAnswer" class="space-y-3 rounded-lg border border-accent/30 bg-accent/5 px-4 py-3">
      <div v-for="(question, index) in turn.asked" :key="index">
        <div class="mb-1.5 text-sm">{{ question.question }}</div>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="option in question.options"
            :key="option.label"
            class="rounded-md border px-2.5 py-1 text-xs transition-colors"
            :class="choices[index] === option.label ? 'border-accent bg-accent/20 text-text' : 'border-line text-muted hover:text-text'"
            :title="option.note"
            @click="choices[index] = option.label"
          >
            {{ option.label }}
          </button>
          <input v-model="own[index]" class="field max-w-56 py-1 text-xs" placeholder="其他（自己填写）" />
        </div>
      </div>
      <button class="btn-primary" :disabled="!allAnswered" @click="reply">回答</button>
    </div>

    <!-- notices / errors -->
    <p v-for="(notice, index) in turn.notices" :key="index" class="text-xs text-amber-400/90">{{ notice }}</p>
    <p v-if="turn.status === 'failed'" class="text-sm text-down">{{ turn.error }}</p>
    <p v-if="turn.status === 'cancelled'" class="text-xs text-muted">已停止</p>

    <!-- sources + actions -->
    <div v-if="turn.status === 'done' && turn.answer" class="space-y-2">
      <details v-if="turn.sources.length" class="text-xs text-muted">
        <summary class="cursor-pointer hover:text-text">{{ turn.sources.length }} 个数据来源</summary>
        <ol class="selectable mt-1.5 space-y-0.5 pl-1">
          <li v-for="source in turn.sources" :key="source.id">[{{ source.n }}] {{ sourceLine(source) }}</li>
        </ol>
      </details>
      <div class="flex gap-1">
        <button class="btn-ghost text-xs" @click="copy"><component :is="copied ? Check : Copy" :size="13" />{{ copied ? '已复制' : '复制' }}</button>
        <button class="btn-ghost text-xs" @click="exportAs('pdf')"><FileDown :size="13" />PDF</button>
        <button class="btn-ghost text-xs" @click="exportAs('md')"><FileText :size="13" />Markdown</button>
      </div>
    </div>
  </section>
</template>
