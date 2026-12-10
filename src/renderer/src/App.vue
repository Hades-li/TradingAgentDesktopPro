<script setup lang="ts">
import { onMounted } from 'vue'
import Sidebar from './components/Sidebar.vue'
import AnalysisView from './views/AnalysisView.vue'
import MarketsView from './views/MarketsView.vue'
import SettingsView from './views/SettingsView.vue'
import { listen, refreshSessions, store } from './lib/store'

onMounted(() => {
  listen()
  void refreshSessions()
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
  </div>
</template>
