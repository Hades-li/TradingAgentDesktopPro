<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowUp, ChevronDown, Square, X } from 'lucide-vue-next'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger
} from 'reka-ui'
import TurnCard from '../components/TurnCard.vue'
import { PINNED, SKILLS, type SkillDef, skillQuestion } from '../lib/skills'
import { ask, cancel, store } from '../lib/store'

const input = ref('')
const scroller = ref<HTMLElement>()
const box = ref<HTMLTextAreaElement>()

const examples = [
  '用 DCF 估值看看英伟达现在贵不贵',
  '比特币未来一个月的主要风险有哪些？',
  '贵州茅台最新财报解读',
  '腾讯控股和阿里巴巴，哪个更值得关注？'
]

const pinned = SKILLS.filter((skill) => PINNED.includes(skill.id))
const more = SKILLS.filter((skill) => !PINNED.includes(skill.id))
const skill = ref<SkillDef | null>(null)

/** Whether the input may be sent: a skill about nothing in particular may go with an empty box. */
const ready = computed(() => Boolean(input.value.trim() || skill.value?.input === 'none'))

function pickSkill(next: SkillDef): void {
  skill.value = skill.value?.id === next.id ? null : next
  void nextTick(() => box.value?.focus())
}

function submit(): void {
  if (!ready.value || store.busy) return
  void ask(skill.value ? skillQuestion(skill.value, input.value) : input.value)
  input.value = ''
  skill.value = null
}

function onKey(event: KeyboardEvent): void {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    submit()
  }
}

watch(
  () => store.draft,
  (draft) => {
    if (!draft) return
    input.value = draft
    store.draft = ''
    void nextTick(() => box.value?.focus())
  }
)

watch(
  () => [store.turns.length, store.turns.at(-1)?.answer.length, store.turns.at(-1)?.agents.length],
  async () => {
    const el = scroller.value
    if (!el) return
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160
    await nextTick()
    if (nearBottom) el.scrollTop = el.scrollHeight
  }
)
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <header class="drag h-14 shrink-0 border-b border-line" />

    <div ref="scroller" class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto max-w-3xl space-y-10 px-6 py-8">
        <div v-if="!store.turns.length" class="pt-16 text-center">
          <h1 class="text-2xl font-semibold">今天想研究什么？</h1>
          <p class="mt-2 text-sm text-muted">问一个关于股票、加密货币或宏观经济的问题，四位专家会分工研究并给出带来源的结论。</p>
          <div class="mx-auto mt-8 grid max-w-xl grid-cols-2 gap-2">
            <button
              v-for="example in examples"
              :key="example"
              class="rounded-lg border border-line px-3 py-2.5 text-left text-sm text-muted transition-colors hover:border-accent/50 hover:text-text"
              @click="input = example; box?.focus()"
            >
              {{ example }}
            </button>
          </div>
        </div>
        <TurnCard v-for="(turn, index) in store.turns" :key="turn.id + index" :turn="turn" :last="index === store.turns.length - 1" />
      </div>
    </div>

    <div class="shrink-0 px-6 pb-5">
      <div class="mx-auto max-w-3xl">
        <p v-if="store.error" class="mb-2 text-sm text-down">{{ store.error }}</p>
        <div class="mb-2 flex flex-wrap items-center gap-1.5">
          <button
            v-for="item in pinned"
            :key="item.id"
            class="rounded-full border px-2.5 py-0.5 text-xs transition-colors"
            :class="skill?.id === item.id ? 'border-accent/60 bg-accent/15 text-text' : 'border-line text-muted hover:border-accent/40 hover:text-text'"
            :title="item.hint"
            @click="pickSkill(item)"
          >
            {{ item.label }}
          </button>
          <DropdownMenuRoot>
            <DropdownMenuTrigger
              class="flex items-center gap-0.5 rounded-full border px-2.5 py-0.5 text-xs outline-none transition-colors data-[state=open]:border-accent/50 data-[state=open]:text-text"
              :class="skill && !PINNED.includes(skill.id) ? 'border-accent/60 bg-accent/15 text-text' : 'border-line text-muted hover:text-text'"
            >
              {{ skill && !PINNED.includes(skill.id) ? skill.label : '更多' }}<ChevronDown :size="12" />
            </DropdownMenuTrigger>
            <DropdownMenuPortal>
              <DropdownMenuContent
                side="top"
                align="start"
                :side-offset="6"
                :collision-padding="12"
                class="z-50 max-h-96 w-72 overflow-y-auto rounded-lg border border-line bg-raised p-1 shadow-xl shadow-black/40 data-[state=open]:animate-[pop_.12s_ease-out]"
              >
                <DropdownMenuItem
                  v-for="item in more"
                  :key="item.id"
                  class="cursor-pointer rounded-md px-2.5 py-1.5 outline-none data-[highlighted]:bg-bg"
                  @select="pickSkill(item)"
                >
                  <div class="text-sm" :class="skill?.id === item.id ? 'text-accent' : 'text-text'">{{ item.label }}</div>
                  <div class="text-xs text-muted">{{ item.hint }}</div>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenuRoot>
        </div>
        <div class="rounded-xl border border-line bg-panel focus-within:border-accent/50">
          <div v-if="skill" class="flex items-center gap-2 px-4 pt-3 text-xs">
            <span class="flex items-center gap-1 rounded bg-accent/15 px-2 py-0.5 text-accent">
              {{ skill.label }}
              <button class="hover:text-text" title="取消" @click="skill = null"><X :size="11" /></button>
            </span>
            <span class="truncate text-muted">{{ skill.hint }}</span>
          </div>
          <textarea
            ref="box"
            v-model="input"
            rows="2"
            class="block max-h-48 w-full resize-none bg-transparent px-4 pt-3 text-sm outline-none placeholder:text-muted"
            :placeholder="skill ? `${skill.placeholder}，回车发送` : '输入问题，回车发送，Shift+回车换行'"
            @keydown="onKey"
          />
          <div class="flex items-center justify-between px-2 pb-2">
            <div class="flex rounded-md bg-raised p-0.5 text-xs">
              <button
                v-for="mode in (['auto', 'plan'] as const)"
                :key="mode"
                class="rounded px-2.5 py-1 transition-colors"
                :class="store.mode === mode ? 'bg-bg text-text' : 'text-muted hover:text-text'"
                :title="mode === 'auto' ? '由分析师自动决定研究深度' : '先给出研究计划，确认后再执行'"
                @click="store.mode = mode"
              >
                {{ mode === 'auto' ? '自动' : '先出计划' }}
              </button>
            </div>
            <button v-if="store.busy" class="btn-line" @click="cancel"><Square :size="12" />停止</button>
            <button v-else class="btn-primary h-8 w-8 justify-center p-0" :disabled="!ready" @click="submit"><ArrowUp :size="16" /></button>
          </div>
        </div>
        <p class="mt-2 text-center text-[11px] text-muted/70">分析结果由 AI 生成，仅供研究参考，不构成投资建议</p>
      </div>
    </div>
  </div>
</template>
