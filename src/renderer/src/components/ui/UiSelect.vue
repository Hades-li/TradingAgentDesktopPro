<script setup lang="ts" generic="T extends string">
import { Check, ChevronDown } from 'lucide-vue-next'
import {
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport
} from 'reka-ui'

defineProps<{ options: { value: T; label: string; hint?: string }[]; placeholder?: string }>()
const model = defineModel<T>()
</script>

<template>
  <SelectRoot v-model="model">
    <SelectTrigger
      class="field flex items-center justify-between gap-2 text-left data-[state=open]:border-accent/60"
    >
      <SelectValue :placeholder="placeholder ?? '请选择'" class="truncate data-[placeholder]:text-muted" />
      <ChevronDown :size="15" class="shrink-0 text-muted" />
    </SelectTrigger>
    <SelectPortal>
      <SelectContent
        position="popper"
        :side-offset="6"
        class="z-50 max-h-80 w-[var(--reka-select-trigger-width)] overflow-hidden rounded-lg border border-line bg-raised p-1 shadow-xl shadow-black/40 data-[state=open]:animate-[pop_.12s_ease-out]"
      >
        <SelectViewport>
          <SelectItem
            v-for="option in options"
            :key="option.value"
            :value="option.value"
            class="relative flex cursor-pointer items-center rounded-md py-2 pl-8 pr-3 text-sm text-text outline-none data-[highlighted]:bg-accent/15 data-[state=checked]:text-accent"
          >
            <SelectItemIndicator class="absolute left-2.5"><Check :size="14" /></SelectItemIndicator>
            <SelectItemText>{{ option.label }}</SelectItemText>
            <span v-if="option.hint" class="ml-auto pl-3 text-xs text-muted">{{ option.hint }}</span>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
