import type { CSSProperties } from 'react'
import type { MenuStyleId } from '@/lib/ui-kit/menu-look'

// Presentation only. Folder-defined integrations still keep their own API,
// account or subscription rules for storage and skill access.
const extensions = new Set(['claude-extension', 'playwright', 'chrome-devtools', 'netlify', 'agentmail', 'comet', 'chrome-extension'])
const headers = ['SUBSCRIPTIONS — OAUTH', 'API KEYS', 'ACCOUNTS', 'EXTENSIONS / MCPS']
const priority = (id: string) => id === 'elevenlabs' ? 0 : id === 'xai' ? 1 : 2

export function keySections<T extends { id: string; kind: string }>(keys: T[]) {
  const groups = headers.map(title => ({ title, rows: [] as T[] }))
  for (const key of keys) {
    const extension = extensions.has(key.id) || key.kind === 'extension' || key.kind === 'mcp'
    const index = extension ? 3 : key.kind === 'subscription' ? 0 : key.kind === 'api' ? 1 : 2
    groups[index].rows.push(key)
  }
  groups[1].rows.sort((a, b) => priority(a.id) - priority(b.id))
  return groups.filter(group => group.rows.length)
}

export const HEADING = 'mb-3 border-b border-[color-mix(in_srgb,currentColor_30%,transparent)] pb-1.5 text-[16px] font-black tracking-[0.09em] leading-tight'
export const OPEN_ICONS = new Set(['claude-extension', 'playwright', 'chrome-devtools', 'huggingface', 'anthropic', 'claude', 'github', 'google', 'netlify', 'openrouter', 'resend', 'stripe', 'supabase', 'vercel', 'xai', 'gemini', 'grok', 'elevenlabs', 'deepgram', 'mistral', 'giphy', 'telegram', 'whatsapp', 'googleplay', 'appledev', 'pixabay', 'card', 'instagram', 'ads', 'comet', 'vps', 'pi', 'mac'])

export function ownedStyle(theme: MenuStyleId, configured: boolean): CSSProperties {
  if (!configured) return {}
  const paper = theme === 'parchment'
  return {
    borderColor: paper ? '#26734a' : '#42cb91',
    background: paper ? 'rgba(95, 183, 108, 0.23)' : 'rgba(6, 79, 56, 0.52)',
  }
}
