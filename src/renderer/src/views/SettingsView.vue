<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Check, RefreshCw } from 'lucide-vue-next'
import { PROVIDERS, type ModelOption, type Provider, type SettingsView } from '@shared/protocol'
import type { UpdateState } from '@shared/update'
import { message, refreshConfigured } from '../lib/store'
import UiCombobox from '../components/ui/UiCombobox.vue'
import UiSelect from '../components/ui/UiSelect.vue'
import UiTip from '../components/ui/UiTip.vue'

const PROVIDER_LABELS: Record<Provider, string> = {
  'openai-compatible': '自建 / 兼容 OpenAI 的服务',
  anthropic: 'Anthropic (Claude)',
  openai: 'OpenAI',
  google: 'Google (Gemini)',
  deepseek: 'DeepSeek',
  openrouter: 'OpenRouter',
  tauric: 'Tauric'
}

const view = ref<SettingsView | null>(null)
const provider = ref<Provider>('openai-compatible')
const model = ref('')
const baseURL = ref('')
const contextWindow = ref<number | null>(null)
const apiKey = ref('')
const tauricKey = ref('')
const models = ref<ModelOption[]>([])
const loadingModels = ref(false)
const saving = ref(false)
const status = ref<{ ok: boolean; text: string } | null>(null)
const version = ref('')
const update = ref<UpdateState>({ phase: 'idle' })
const checking = ref(false)
const checked = ref(false)

const providerOptions = PROVIDERS.map((id) => ({
  value: id,
  label: PROVIDER_LABELS[id],
  ...(id === 'tauric' ? { hint: '消耗 Tauric 点数' } : {})
}))

const TAURIC_MODEL_TIP = [
  '选用 Tauric 云端模型后，每次提问都按用掉的文字量扣 Tauric 的 AI 点数：每 1000 个 token（模型计算文字的单位）输入扣 10 点、输出扣 50 点。',
  '默认 Standard 档每天送 7000 AI 点数，北京时间早上 8 点重置。',
  '用完后当天的提问会被拒绝，可等第二天重置，或在 tauric.ai 用量页兑换邀请码。'
]
const TAURIC_DATA_TIP = [
  '配置后，分析时查财报、新闻、公告、宏观数据会走 Tauric，每次成功查询扣 1 个数据点数，查询失败不扣。',
  '默认 Standard 档每天送 3000 数据点数，北京时间早上 8 点重置。',
  '不填也能分析，只用免费的行情和价格数据。剩余点数可在 tauric.ai 用量页查看。'
]
const modelOptions = computed(() =>
  models.value.map((option) => ({
    value: option.id,
    ...(option.name !== option.id ? { label: option.name } : {}),
    ...(option.context ? { hint: `${Math.round(option.context / 1000)}K` } : {})
  }))
)

const isServer = computed(() => provider.value === 'openai-compatible')
const keyStored = computed(() => Boolean(view.value?.keys[isServer.value ? 'model' : provider.value]))

function fill(next: SettingsView): void {
  view.value = next
  if (next.provider) provider.value = next.provider
  model.value = next.model ?? ''
  baseURL.value = next.baseURL ?? ''
  contextWindow.value = next.contextWindow
}

async function loadModels(): Promise<void> {
  models.value = []
  if (isServer.value && !baseURL.value.trim()) return
  loadingModels.value = true
  try {
    models.value = await window.api.settings.models(provider.value, baseURL.value)
  } catch (error) {
    status.value = { ok: false, text: message(error) }
  } finally {
    loadingModels.value = false
  }
}

watch(provider, (next, previous) => {
  if (previous && next !== view.value?.provider) model.value = ''
  void loadModels()
})

async function save(): Promise<void> {
  saving.value = true
  status.value = null
  try {
    fill(
      await window.api.settings.save({
        provider: provider.value,
        model: model.value,
        ...(isServer.value ? { baseURL: baseURL.value } : {}),
        ...(contextWindow.value ? { contextWindow: contextWindow.value } : {}),
        ...(apiKey.value.trim() ? { apiKey: apiKey.value } : {})
      })
    )
    apiKey.value = ''
    void refreshConfigured()
    status.value = { ok: true, text: '已保存，下一次提问起生效' }
  } catch (error) {
    status.value = { ok: false, text: message(error) }
  } finally {
    saving.value = false
  }
}

async function saveTauric(): Promise<void> {
  status.value = null
  try {
    fill(await window.api.settings.saveTauricKey(tauricKey.value))
    tauricKey.value = ''
    status.value = { ok: true, text: 'Tauric Key 已保存' }
  } catch (error) {
    status.value = { ok: false, text: message(error) }
  }
}

async function checkUpdate(): Promise<void> {
  checking.value = true
  try {
    update.value = await window.api.update.check()
    checked.value = true
  } finally {
    checking.value = false
  }
}

onMounted(async () => {
  fill(await window.api.settings.get())
  void loadModels()
  version.value = await window.api.app.version()
  update.value = await window.api.update.state()
  window.api.update.onChange((state) => (update.value = state))
})
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <header class="drag flex h-14 shrink-0 items-center border-b border-line px-6">
      <h1 class="text-sm font-medium">设置</h1>
    </header>
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto max-w-2xl space-y-8 px-6 py-8">
        <p v-if="status" class="text-sm" :class="status.ok ? 'text-up' : 'text-down'">{{ status.text }}</p>
        <p v-for="problem in view?.problems ?? []" :key="problem" class="text-xs text-amber-400/90">{{ problem }}</p>

        <section class="space-y-4">
          <div>
            <h2 class="font-medium">分析模型</h2>
            <p class="mt-1 text-xs text-muted">与命令行版 tradingagents 共用同一份配置（~/.tauric/tradingagents）。密钥只保存在本机。</p>
          </div>

          <div class="space-y-1.5">
            <span class="flex items-center gap-1.5 text-xs text-muted">
              服务商
              <UiTip v-if="provider === 'tauric'" title="会消耗 Tauric AI 点数" :lines="TAURIC_MODEL_TIP" />
            </span>
            <UiSelect v-model="provider" :options="providerOptions" />
          </div>

          <label v-if="isServer" class="block space-y-1.5">
            <span class="text-xs text-muted">服务地址（Base URL）</span>
            <input v-model="baseURL" class="field" placeholder="http://localhost:11434/v1" @change="loadModels" />
          </label>

          <div class="space-y-1.5">
            <span class="flex items-center justify-between text-xs text-muted">
              模型
              <button class="flex items-center gap-1 hover:text-text" @click="loadModels">
                <RefreshCw :size="12" :class="loadingModels ? 'animate-spin' : ''" />读取列表
              </button>
            </span>
            <UiCombobox v-model="model" :options="modelOptions" :loading="loadingModels" placeholder="选择或直接输入模型名称" />
          </div>

          <label class="block space-y-1.5">
            <span class="text-xs text-muted">API Key <template v-if="keyStored">（已保存，留空则不修改）</template></span>
            <input v-model="apiKey" type="password" class="field" :placeholder="keyStored ? '••••••••' : '粘贴密钥'" autocomplete="off" />
          </label>

          <label class="block space-y-1.5">
            <span class="text-xs text-muted">上下文窗口（tokens，可选）</span>
            <input v-model.number="contextWindow" type="number" min="1000" class="field" placeholder="留空自动判断，如 200000" />
          </label>

          <button class="btn-primary" :disabled="saving || !model.trim()" @click="save">保存模型设置</button>
        </section>

        <section class="space-y-3 border-t border-line pt-8">
          <div>
            <h2 class="flex items-center gap-2 font-medium">
              Tauric 数据 Key
              <UiTip title="会消耗 Tauric 数据点数" :lines="TAURIC_DATA_TIP" />
              <span v-if="view?.tauricKey" class="flex items-center gap-1 text-xs font-normal text-up"><Check :size="12" />已配置</span>
            </h2>
            <p class="mt-1 text-xs text-muted">用于财报、新闻、公告等深度数据。不填也能用行情与价格数据。</p>
          </div>
          <div class="flex gap-2">
            <input v-model="tauricKey" type="password" class="field" placeholder="粘贴 Tauric Key" autocomplete="off" />
            <button class="btn-line shrink-0" :disabled="!tauricKey.trim()" @click="saveTauric">保存</button>
          </div>
        </section>

        <section class="space-y-3 border-t border-line pt-8">
          <h2 class="font-medium">关于</h2>
          <div class="flex items-center justify-between text-sm">
            <span class="text-muted">当前版本 {{ version }}</span>
            <button class="btn-line" :disabled="checking" @click="checkUpdate">
              <RefreshCw :size="13" :class="checking ? 'animate-spin' : ''" />检查更新
            </button>
          </div>
          <p v-if="update.phase === 'error'" class="text-xs text-down">{{ update.message }}</p>
          <p v-else-if="update.phase !== 'idle'" class="text-xs text-accent">发现新版本 {{ update.version }}，可在左下角下载安装</p>
          <p v-else-if="checked" class="text-xs text-muted">已是最新版本（开发模式下不检查）</p>
          <p class="text-xs text-muted">分析引擎：TradingAgents 1.0.4（Apache-2.0，Tauric Research）</p>
        </section>
      </div>
    </div>
  </div>
</template>
