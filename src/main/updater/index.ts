/**
 * In-app updates from the GitHub releases electron-builder publishes to: a manifest check shortly after
 * start and every few hours, then a download the user starts and an install that waits for any running
 * analysis. Only a packaged app checks (TRADINGAGENTS_UPDATE_URL points a dev build at a test feed).
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type BrowserWindow, app, dialog, net } from 'electron'
import type { UpdateState } from '@shared/update'
import { installUpdate } from './install'
import { feedFromAppUpdateConfig, staticFeed, type UpdateFeed } from './manifest'
import { mainT } from './text'
import { Updater } from './updater'

const FIRST_CHECK_DELAY_MS = 10_000
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000

function resolveFeed(): UpdateFeed | null {
  const override = process.env.TRADINGAGENTS_UPDATE_URL
  if (override) return staticFeed(override)
  if (!app.isPackaged) return null
  try {
    return feedFromAppUpdateConfig(readFileSync(join(process.resourcesPath, 'app-update.yml'), 'utf-8'))
  } catch {
    return null
  }
}

export interface UpdaterHost {
  publish: (state: UpdateState) => void
  hasActiveRuns: () => boolean
  window: () => BrowserWindow | null
}

export function createUpdater(host: UpdaterHost): Updater | null {
  const feed = resolveFeed()
  if (!feed) return null
  const updater = new Updater({
    feed,
    platform: process.platform,
    arch: process.arch,
    currentVersion: app.getVersion(),
    workDir: join(app.getPath('userData'), 'updates'),
    fetch: (url, init) => net.fetch(url, init),
    publish: host.publish,
    hasActiveRuns: host.hasActiveRuns,
    confirmInterrupt: async (version) => {
      const options = {
        type: 'warning' as const,
        message: '有分析正在进行',
        detail: `现在安装 ${version} 会中断正在进行的分析。`,
        buttons: ['仍然安装', '稍后'],
        defaultId: 1,
        cancelId: 1
      }
      const parent = host.window()
      const { response } = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)
      return response === 0
    },
    install: installUpdate,
    messages: {
      httpError: (status) => mainT()('updateHttpError', { status: String(status) }),
      badManifest: () => mainT()('updateBadManifest'),
      checksumMismatch: () => mainT()('updateChecksumMismatch')
    }
  })
  return updater.supported ? updater : null
}

export function scheduleUpdateChecks(updater: Updater): void {
  const check = (): void => {
    updater.check().catch((error) => console.warn('[updater] check failed:', error))
  }
  setTimeout(() => {
    void updater.cleanup().then(check)
    setInterval(check, CHECK_INTERVAL_MS).unref()
  }, FIRST_CHECK_DELAY_MS).unref()
}
