/**
 * The allow-list bridge: the only things the window can ask of the main process. No channel reads a key back.
 */

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  EngineEnvelope,
  ExportRequest,
  MarketItem,
  MarketKey,
  Mode,
  ModelOption,
  OpenedSession,
  PricePoint,
  Provider,
  SessionSummary,
  SettingsInput,
  SettingsView
} from '@shared/protocol'
import type { UpdateState } from '@shared/update'

function listen<T>(channel: string, listener: (payload: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, payload: T): void => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api = {
  engine: {
    newSession: (): Promise<OpenedSession> => ipcRenderer.invoke('engine:new'),
    open: (id: string): Promise<OpenedSession> => ipcRenderer.invoke('engine:open', id),
    sessions: (): Promise<SessionSummary[]> => ipcRenderer.invoke('engine:sessions'),
    ask: (question: string, mode: Mode): Promise<string> => ipcRenderer.invoke('engine:ask', question, mode),
    cancel: (): Promise<void> => ipcRenderer.invoke('engine:cancel'),
    onEvent: (listener: (envelope: EngineEnvelope) => void) => listen('engine:event', listener),
    onIdle: (listener: (session: string) => void) => listen('engine:idle', listener),
    onNotice: (listener: (text: string) => void) => listen('engine:notice', listener)
  },
  market: {
    list: (market: MarketKey, fresh?: boolean): Promise<MarketItem[]> =>
      ipcRenderer.invoke('market:list', market, fresh),
    search: (market: MarketKey, text: string): Promise<MarketItem[]> =>
      ipcRenderer.invoke('market:search', market, text),
    history: (symbol: string, range?: string): Promise<PricePoint[]> =>
      ipcRenderer.invoke('market:history', symbol, range)
  },
  settings: {
    get: (): Promise<SettingsView> => ipcRenderer.invoke('settings:get'),
    save: (input: SettingsInput): Promise<SettingsView> => ipcRenderer.invoke('settings:save', input),
    saveTauricKey: (key: string): Promise<SettingsView> => ipcRenderer.invoke('settings:tauricKey', key),
    models: (provider: Provider, baseURL?: string): Promise<ModelOption[]> =>
      ipcRenderer.invoke('settings:models', provider, baseURL)
  },
  report: {
    export: (request: ExportRequest): Promise<string | null> => ipcRenderer.invoke('report:export', request)
  },
  app: {
    version: (): Promise<string> => ipcRenderer.invoke('app:version'),
    platform: process.platform
  },
  update: {
    state: (): Promise<UpdateState> => ipcRenderer.invoke('update:get'),
    check: (): Promise<UpdateState> => ipcRenderer.invoke('update:check'),
    download: (): Promise<void> => ipcRenderer.invoke('update:download'),
    install: (): Promise<void> => ipcRenderer.invoke('update:install'),
    onChange: (listener: (state: UpdateState) => void) => listen('update:changed', listener)
  }
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
