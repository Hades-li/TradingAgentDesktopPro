<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { ChevronDown, LineChart, MessageSquarePlus, Settings, Sparkles } from 'lucide-vue-next'
import type { UpdateState } from '@shared/update'
import { newChat, openSession, store, type Page } from '../lib/store'
import { since } from '../lib/format'

const isMac = window.api.app.platform === 'darwin'
const update = ref<UpdateState>({ phase: 'idle' })
let stop: (() => void) | undefined

/** Whether the session list is folded away; kept across restarts. */
const FOLDED_KEY = 'sidebar.historyFolded'
const folded = ref(localStorage.getItem(FOLDED_KEY) === '1')
watch(folded, (value) => localStorage.setItem(FOLDED_KEY, value ? '1' : '0'))

onMounted(async () => {
  update.value = await window.api.update.state()
  stop = window.api.update.onChange((state) => (update.value = state))
})
onUnmounted(() => stop?.())

const nav: { page: Page; label: string; icon: unknown }[] = [
  { page: 'markets', label: '市场', icon: LineChart },
  { page: 'analysis', label: '分析', icon: Sparkles },
  { page: 'settings', label: '设置', icon: Settings }
]

function updateText(state: UpdateState): string {
  switch (state.phase) {
    case 'available':
      return `新版本 ${state.version}，点击下载`
    case 'downloading':
      return `下载中 ${state.total ? Math.round((state.received / state.total) * 100) : 0}%`
    case 'ready':
      return `${state.version} 已就绪，点击安装`
    case 'installing':
      return '正在安装…'
    case 'error':
      return `更新失败，点击重试`
    default:
      return ''
  }
}

function onUpdate(): void {
  const phase = update.value.phase
  if (phase === 'available' || phase === 'error') void window.api.update.download()
  else if (phase === 'ready') void window.api.update.install()
}
import { shownQuestion } from '../lib/skills'
</script>

<template>
  <aside class="flex w-60 shrink-0 flex-col border-r border-line bg-panel">
    <div class="drag shrink-0" :class="isMac ? 'h-11' : 'h-4'" />
    <div class="drag px-5 pb-3">
      <span class="text-sm font-semibold tracking-wide">TradingAgents</span>
    </div>

    <nav class="flex flex-col gap-0.5 px-2">
      <button
        v-for="item in nav"
        :key="item.page"
        class="flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors"
        :class="store.page === item.page ? 'bg-raised text-text' : 'text-muted hover:bg-raised/60 hover:text-text'"
        @click="store.page = item.page"
      >
        <component :is="item.icon" :size="16" />
        {{ item.label }}
      </button>
    </nav>

    <div class="mt-5 flex items-center justify-between px-4 pb-1">
      <button
        class="flex items-center gap-1 text-xs text-muted hover:text-text"
        :title="folded ? '展开历史分析' : '折叠历史分析'"
        :aria-expanded="!folded"
        @click="folded = !folded"
      >
        历史分析<ChevronDown :size="14" class="transition-transform" :class="folded ? '-rotate-90' : ''" />
      </button>
      <button class="text-muted hover:text-text disabled:opacity-40" title="新分析" :disabled="store.busy" @click="newChat">
        <MessageSquarePlus :size="15" />
      </button>
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
      <button
        v-for="item in store.sessions"
        v-show="!folded"
        :key="item.id"
        class="group block w-full rounded-md px-3 py-2 text-left transition-colors disabled:cursor-not-allowed"
        :class="store.sessionId === item.id ? 'bg-raised' : 'hover:bg-raised/60'"
        :disabled="store.busy && store.sessionId !== item.id"
        @click="openSession(item.id)"
      >
        <div class="truncate text-sm" :class="store.sessionId === item.id ? 'text-text' : 'text-text/80'">
          {{ item.title ? shownQuestion(item.title) : '（未提问）' }}
        </div>
        <div class="mt-0.5 text-xs text-muted">{{ since(item.updated) }} · {{ item.turns }} 轮</div>
      </button>
      <p v-if="!folded && !store.sessions.length" class="px-3 py-2 text-xs text-muted">还没有分析记录</p>
    </div>

    <button
      v-if="updateText(update)"
      class="m-2 rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-left text-xs text-accent hover:bg-accent/20"
      @click="onUpdate"
    >
      {{ updateText(update) }}
    </button>
  </aside>
</template>
