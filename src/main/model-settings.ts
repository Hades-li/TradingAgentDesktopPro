/**
 * Model choice and keys, kept in the engine's own files (~/.tauric/tradingagents/config.json and
 * credentials.json), so the command-line tool and this app share one setup. Key values never leave
 * the main process: the window only learns whether one is stored.
 */

import { promises as fs } from 'node:fs'
import {
  checkEndpoint,
  loadSettings,
  type Paths,
  saveCredential,
  saveModel,
  writeAtomic
} from '@core/config/index.js'
import { readCredentials } from '@core/config/credentials.js'
import { modelsOf } from '@core/engine/index.js'
import type { ProviderId } from '@core/contracts/index.js'
import type { ModelOption, Provider, SettingsInput, SettingsView } from '@shared/protocol'

async function readConfig(path: string): Promise<Record<string, unknown>> {
  try {
    const parsed = JSON.parse(await fs.readFile(path, 'utf8')) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

export async function readSettings(paths: Paths): Promise<SettingsView> {
  const settings = await loadSettings(process.env, { paths })
  const stored = await readCredentials(paths.credentials, [])
  const config = await readConfig(paths.config)
  const providers = (config.providers ?? {}) as Record<string, { baseURL?: string; contextWindow?: number }>
  const choice = settings.choice ?? (settings.model ? { provider: settings.model.provider, model: settings.model.model } : undefined)
  const provider = (choice?.provider ?? null) as Provider | null
  const keys: SettingsView['keys'] = {}
  for (const name of ['tauric', 'openai', 'anthropic', 'google', 'deepseek', 'openrouter', 'model'] as const) {
    keys[name] = Boolean((stored as Record<string, unknown>)[name]) || Boolean(settings.keyFrom[name as keyof typeof settings.keyFrom])
  }
  return {
    provider,
    model: choice?.model ?? null,
    baseURL: providers['openai-compatible']?.baseURL ?? null,
    contextWindow: provider ? (providers[provider]?.contextWindow ?? null) : null,
    keys,
    tauricKey: Boolean(settings.tauricKey),
    problems: settings.problems
  }
}

export async function saveSettings(paths: Paths, input: SettingsInput): Promise<SettingsView> {
  const model = input.model.trim()
  if (!model) throw new Error('请填写模型名称')
  if (input.provider === 'openai-compatible') {
    const baseURL = input.baseURL?.trim() ?? ''
    const problem = checkEndpoint(baseURL)
    if (problem) throw new Error(problem)
    await rewriteProviderBlock(paths, 'openai-compatible', { baseURL })
  }
  if (input.contextWindow !== undefined) {
    await rewriteProviderBlock(paths, input.provider, { contextWindow: input.contextWindow })
  }
  await saveModel({ provider: input.provider as ProviderId, model }, paths)
  const key = input.apiKey?.trim()
  if (key) {
    await saveCredential(input.provider === 'openai-compatible' ? 'model' : input.provider, key, paths, {
      ...(input.baseURL ? { endpoint: input.baseURL.trim() } : {})
    })
  }
  return readSettings(paths)
}

export async function saveTauricKey(paths: Paths, key: string): Promise<SettingsView> {
  await saveCredential('tauric', key, paths)
  return readSettings(paths)
}

async function rewriteProviderBlock(
  paths: Paths,
  provider: string,
  fields: Record<string, unknown>
): Promise<void> {
  const config = await readConfig(paths.config)
  const blocks = (config.providers ?? {}) as Record<string, Record<string, unknown>>
  const next = {
    ...config,
    providers: { ...blocks, [provider]: { ...(blocks[provider] ?? {}), ...fields } }
  }
  await fs.mkdir(paths.home, { recursive: true })
  await writeAtomic(paths.config, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
}

/** Models the catalog lists for a hosted provider. */
export function catalogModels(provider: Provider): ModelOption[] {
  return modelsOf(provider as ProviderId).map((option) => ({
    id: option.id,
    name: option.name,
    role: option.role,
    ...(option.context ? { context: option.context } : {})
  }))
}

/** Models an OpenAI-compatible server says it serves (GET /models), with its stored key. */
export async function serverModels(paths: Paths, baseURL: string): Promise<ModelOption[]> {
  const problem = checkEndpoint(baseURL)
  if (problem) throw new Error(problem)
  const stored = await readCredentials(paths.credentials, [])
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (stored.model) headers.Authorization = `Bearer ${stored.model}`
  const response = await fetch(`${baseURL.replace(/\/+$/, '')}/models`, {
    headers,
    signal: AbortSignal.timeout(10_000)
  })
  if (!response.ok) throw new Error(`模型列表读取失败（HTTP ${response.status}）`)
  const body = (await response.json()) as { data?: { id?: string }[] }
  const ids = [...new Set((body.data ?? []).map((entry) => entry.id ?? '').filter(Boolean))]
  return ids.sort().map((id) => ({ id, name: id, role: 'server' }))
}
