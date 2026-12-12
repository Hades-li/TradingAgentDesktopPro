<script setup lang="ts">
import { CircleHelp } from 'lucide-vue-next'
import { TooltipArrow, TooltipContent, TooltipPortal, TooltipProvider, TooltipRoot, TooltipTrigger } from 'reka-ui'

defineProps<{ title?: string; lines: string[] }>()
</script>

<template>
  <TooltipProvider :delay-duration="150">
    <TooltipRoot>
      <TooltipTrigger
        as="span"
        class="inline-flex cursor-help items-center text-muted outline-none hover:text-accent"
        tabindex="0"
        @pointerdown.stop
        @click.stop.prevent
      >
        <CircleHelp :size="13" />
      </TooltipTrigger>
      <TooltipPortal>
        <TooltipContent
          side="top"
          :side-offset="6"
          :collision-padding="12"
          class="z-[60] max-w-72 rounded-lg border border-line bg-raised px-3 py-2.5 text-xs leading-relaxed text-text shadow-xl shadow-black/40 data-[state=delayed-open]:animate-[pop_.12s_ease-out]"
        >
          <p v-if="title" class="mb-1 font-medium text-accent">{{ title }}</p>
          <p v-for="line in lines" :key="line" class="text-text/80">{{ line }}</p>
          <TooltipArrow class="fill-raised" :width="10" :height="5" />
        </TooltipContent>
      </TooltipPortal>
    </TooltipRoot>
  </TooltipProvider>
</template>
