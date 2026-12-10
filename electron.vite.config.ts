import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'electron-vite'

const shared = resolve(__dirname, 'src/shared')
const core = resolve(__dirname, 'core')

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': shared, '@core': core } },
    build: {
      // Everything is bundled into out/, so the packaged app ships no node_modules.
      externalizeDeps: false,
      minify: true,
      rolldownOptions: { input: resolve(__dirname, 'src/main/index.ts') }
    }
  },
  preload: {
    resolve: { alias: { '@shared': shared } },
    build: {
      externalizeDeps: false,
      rolldownOptions: { input: resolve(__dirname, 'src/preload/index.ts') }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: { alias: { '@shared': shared, '@renderer': resolve(__dirname, 'src/renderer/src') } },
    plugins: [vue(), tailwindcss()],
    build: {
      outDir: resolve(__dirname, 'out/renderer'),
      minify: true,
      rolldownOptions: { input: resolve(__dirname, 'src/renderer/index.html') }
    }
  }
})
