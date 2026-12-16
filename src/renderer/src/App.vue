<script setup lang="ts">
import { onMounted } from 'vue'
import ResearchReader from './components/ResearchReader.vue'
import Sidebar from './components/Sidebar.vue'
import AnalysisView from './views/AnalysisView.vue'
import MarketsView from './views/MarketsView.vue'
import SettingsView from './views/SettingsView.vue'
import { listenResearch } from './lib/research'
import { listen, refreshConfigured, refreshSessions, store } from './lib/store'

onMounted(() => {
  listen()
  listenResearch()
  void refreshSessions()
  void refreshConfigured()
})
</script>

<template>
  <div class="flex h-full">
    <Sidebar />
    <main class="flex min-w-0 flex-1 flex-col">
      <AnalysisView v-show="store.page === 'analysis'" />
      <MarketsView v-if="store.page === 'markets'" />
      <SettingsView v-if="store.page === 'settings'" />
    </main>
    <ResearchReader />
  </div>
</template>
