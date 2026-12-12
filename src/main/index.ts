/**
 * Electron entry: one window, the engine in this process, every capability the window has listed in
 * the preload bridge.
 */

import { join } from 'node:path'
import { BrowserWindow, Menu, app, ipcMain, shell } from 'electron'
import type { ExportRequest, MarketKey, Mode, Provider, ResearchKind, SettingsInput } from '@shared/protocol'
import type { UpdateState } from '@shared/update'
import { EngineHost } from './engine-host'
import { exportReport } from './exporter'
import { marketList, marketSearch, priceHistory } from './markets'
import { catalogModels, readSettings, saveSettings, saveTauricKey, serverModels } from './model-settings'
import { ResearchHost } from './research'
import { createUpdater, scheduleUpdateChecks } from './updater'
import type { Updater } from './updater/updater'

let mainWindow: BrowserWindow | null = null

const send = (channel: string, payload: unknown): void => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload)
}

const engine = new EngineHost(send)
const research = new ResearchHost(engine.paths, send)

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    show: false,
    backgroundColor: '#0b0d12',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 16, y: 18 },
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  mainWindow.on('ready-to-show', () => mainWindow?.show())
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })
  const devServer = process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && devServer) void mainWindow.loadURL(devServer)
  else void mainWindow.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}

function registerIpc(updater: Updater | null): void {
  ipcMain.handle('engine:new', () => engine.newSession())
  ipcMain.handle('engine:open', (_e, id: string) => engine.openSession(id))
  ipcMain.handle('engine:sessions', () => engine.sessions())
  ipcMain.handle('engine:ask', (_e, question: string, mode: Mode) => engine.ask(question, mode))
  ipcMain.handle('engine:cancel', () => engine.cancel())

  ipcMain.handle('market:list', (_e, market: MarketKey, fresh?: boolean) => marketList(market, fresh))
  ipcMain.handle('market:search', (_e, market: MarketKey, text: string) => marketSearch(market, text))
  ipcMain.handle('market:history', (_e, symbol: string, range?: string) => priceHistory(symbol, range))

  ipcMain.handle('settings:get', () => readSettings(engine.paths))
  ipcMain.handle('settings:save', async (_e, input: SettingsInput) => {
    const view = await saveSettings(engine.paths, input)
    await engine.reload()
    return view
  })
  ipcMain.handle('settings:tauricKey', async (_e, key: string) => {
    const view = await saveTauricKey(engine.paths, key)
    await engine.reload()
    return view
  })
  ipcMain.handle('settings:models', (_e, provider: Provider, baseURL?: string) =>
    provider === 'openai-compatible' ? serverModels(engine.paths, baseURL ?? '') : catalogModels(provider)
  )

  ipcMain.handle('research:credits', () => research.credits())
  ipcMain.handle('research:saved', (_e, symbol: string, kind: ResearchKind) => research.saved(symbol, kind))
  ipcMain.handle('research:shared', (_e, symbol: string, name: string) => research.shared(symbol, name))
  ipcMain.handle('research:start', (_e, symbol: string, name: string) => research.start(symbol, name))
  ipcMain.handle('research:cancel', () => research.cancel())
  ipcMain.handle('research:busy', () => research.busy)
  ipcMain.handle('research:translate', (_e, symbol: string, kind: ResearchKind) => research.translate(symbol, kind))
  ipcMain.handle('research:stopTranslate', (_e, symbol: string, kind: ResearchKind) => research.stopTranslate(symbol, kind))

  ipcMain.handle('report:export', (_e, request: ExportRequest) => exportReport(mainWindow, request))

  ipcMain.handle('app:version', () => app.getVersion())
  ipcMain.handle('update:get', (): UpdateState => updater?.state ?? { phase: 'idle' })
  ipcMain.handle('update:check', async () => {
    if (!updater) return { phase: 'idle' } satisfies UpdateState
    await updater.check()
    return updater.state
  })
  ipcMain.handle('update:download', () => updater?.download())
  ipcMain.handle('update:install', () => updater?.install())
}

function installMenu(): void {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null)
    return
  }
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'editMenu' },
      { role: 'viewMenu' },
      { role: 'windowMenu' }
    ])
  )
}

app.whenReady().then(() => {
  const updater = createUpdater({
    publish: (state) => send('update:changed', state),
    hasActiveRuns: () => engine.busy || research.busy,
    window: () => mainWindow
  })
  registerIpc(updater)
  installMenu()
  createWindow()
  if (updater) scheduleUpdateChecks(updater)
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// A turn left running keeps spending the user's model credits.
app.on('before-quit', () => void engine.close())

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
