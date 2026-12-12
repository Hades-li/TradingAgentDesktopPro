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
  ResearchEvent,
  ResearchKind,
  ResearchReport,
  ResearchTranslation,
  TauricCredits,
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
  research: {
    credits: (): Promise<TauricCredits> => ipcRenderer.invoke('research:credits'),
    saved: (symbol: string, kind: ResearchKind): Promise<ResearchReport | null> =>
      ipcRenderer.invoke('research:saved', symbol, kind),
    shared: (symbol: string, name: string): Promise<ResearchReport> => ipcRenderer.invoke('research:shared', symbol, name),
    start: (symbol: string, name: string): Promise<void> => ipcRenderer.invoke('research:start', symbol, name),
    cancel: (): Promise<void> => ipcRenderer.invoke('research:cancel'),
    busy: (): Promise<boolean> => ipcRenderer.invoke('research:busy'),
    translate: (symbol: string, kind: ResearchKind): Promise<void> => ipcRenderer.invoke('research:translate', symbol, kind),
    stopTranslate: (symbol: string, kind: ResearchKind): Promise<void> =>
      ipcRenderer.invoke('research:stopTranslate', symbol, kind),
    onEvent: (listener: (event: ResearchEvent) => void) => listen('research:event', listener),
    onTranslation: (listener: (event: ResearchTranslation) => void) => listen('research:translation', listener)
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
