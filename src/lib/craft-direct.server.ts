import type { CraftModelOption } from './craft-models'
import { isSubscription } from './craft-models'
import { directKeys } from './craft-access.server'
import { CRAFT_SYSTEM_PROMPT } from './craft-prompt'

const endpoints = {
  openai: 'https://api.openai.com/v1/chat/completions',
  google: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  xai: 'https://api.x.ai/v1/chat/completions',
  anthropic: 'https://api.anthropic.com/v1/messages',
}

// Only a local, explicitly selected catalog entry can enter here. No user-supplied URL or model name.
export function directCraftRequest(option: CraftModelOption, prompt: string, signal: AbortSignal) {
  const { provider, apiModel: model } = option
  if (!model || isSubscription(provider) || provider === 'openrouter') return null
  const key = directKeys(process.env)[provider]
  if (!key) return null
  const user = { role: 'user', content: 'Design a 3D scene for: ' + prompt.trim() }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (provider === 'anthropic') {
    headers['x-api-key'] = key
    headers['anthropic-version'] = '2023-06-01'
  } else headers.Authorization = 'Bearer ' + key
  const body = provider === 'anthropic'
    ? { model, system: CRAFT_SYSTEM_PROMPT, messages: [user], max_tokens: 16384, stream: true }
    : { model, messages: [{ role: 'system', content: CRAFT_SYSTEM_PROMPT }, user], stream: true }
  return fetch(endpoints[provider], { method: 'POST', redirect: 'error', signal, headers, body: JSON.stringify(body) })
}
