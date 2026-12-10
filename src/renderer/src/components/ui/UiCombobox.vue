<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, Loader2 } from 'lucide-vue-next'
import {
  AutocompleteAnchor,
  AutocompleteContent,
  AutocompleteInput,
  AutocompleteItem,
  AutocompletePortal,
  AutocompleteRoot,
  AutocompleteTrigger,
  AutocompleteViewport
} from 'reka-ui'

/** A text field with suggestions: any value may be typed, or one picked from the list. */
const props = defineProps<{ options: { value: string; label?: string; hint?: string }[]; placeholder?: string; loading?: boolean }>()
const model = defineModel<string>({ default: '' })

// Opening shows every option; typing narrows them.
const typed = ref(false)
const shown = computed(() => {
  const text = model.value.trim().toLowerCase()
  if (!typed.value || !text) return props.options
  return props.options.filter((option) => `${option.value} ${option.label ?? ''}`.toLowerCase().includes(text))
})
</script>

<template>
  <AutocompleteRoot v-model="model" open-on-click ignore-filter :reset-search-term-on-blur="false" @update:open="(open: boolean) => open || (typed = false)">
    <AutocompleteAnchor class="field flex items-center gap-2 py-0 pr-2 focus-within:border-accent/60">
      <AutocompleteInput class="min-w-0 flex-1 bg-transparent py-2 outline-none placeholder:text-muted" :placeholder="placeholder" @input="typed = true" />
      <Loader2 v-if="loading" :size="14" class="animate-spin text-muted" />
      <AutocompleteTrigger class="text-muted hover:text-text"><ChevronDown :size="15" /></AutocompleteTrigger>
    </AutocompleteAnchor>
    <AutocompletePortal>
      <AutocompleteContent
        position="popper"
        :side-offset="6"
        class="z-50 max-h-80 w-[var(--reka-combobox-trigger-width)] overflow-hidden rounded-lg border border-line bg-raised p-1 shadow-xl shadow-black/40 data-[state=open]:animate-[pop_.12s_ease-out]"
      >
        <AutocompleteViewport class="max-h-72 overflow-y-auto">
          <div v-if="!shown.length" class="px-3 py-2 text-xs text-muted">
            {{ options.length ? '没有匹配的模型，可直接使用输入的名称' : '暂无可选列表，可直接输入名称' }}
          </div>
          <AutocompleteItem
            v-for="option in shown"
            :key="option.value"
            :value="option.value"
            class="flex cursor-pointer items-center rounded-md px-3 py-2 text-sm text-text outline-none data-[highlighted]:bg-accent/15"
          >
            <span class="truncate">{{ option.label ?? option.value }}</span>
            <span v-if="option.hint" class="ml-auto shrink-0 pl-3 text-xs text-muted">{{ option.hint }}</span>
          </AutocompleteItem>
        </AutocompleteViewport>
      </AutocompleteContent>
    </AutocompletePortal>
  </AutocompleteRoot>
</template>
