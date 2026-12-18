import { useEffect, useSyncExternalStore } from 'react'
import { canFocusAgentWindowForViewer, type AgentWindow } from '../agent-window-types'

/** These panels run in the current world, outside the agent engine. Match AgentWindowSurface. */
export function canListVoiceWindow(win: AgentWindow, viewer: string, visible?: boolean): boolean {
  return visible !== false && (win.agentType === 'realtime' || win.agentType === 'npc' || win.agentType === 'gemini')
    && canFocusAgentWindowForViewer(win, viewer)
}

export function voiceModelLine(type: AgentWindow['agentType'], model?: string | null): string {
  const gemini = type === 'gemini'
  const name = model?.replace(/^models\//, '').split('-').map(word => word === 'gpt' ? 'GPT' : word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
  return gemini ? `Google · ${name || 'Gemini Live'}` : `OpenAI · ${name || 'Realtime'}`
}

// Only the line shown by the embedded panel. Never read a saved voice session or start a connection for the list.
type Connection = 'idle' | 'starting' | 'connecting' | 'connected' | 'stopped' | 'error'
interface VoiceInfo { status: Connection; model?: string | null; avatar?: string | null }
const lines = new Map<string, VoiceInfo>()
const listeners = new Set<() => void>()
function changed() { listeners.forEach(fn => fn()) }
function subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn) } }

export function useVoiceWindowLine(id: string | undefined, status: Connection, model?: string | null, avatar?: string | null) {
  useEffect(() => {
    if (!id) return
    const line = { status, model, avatar }
    lines.set(id, line)
    changed()
    return () => {
      if (lines.get(id) === line) { lines.delete(id); changed() }
    }
  }, [id, status, model, avatar])
}

export function useVoiceInfo(id: string) {
  return useSyncExternalStore(subscribe, () => lines.get(id), () => undefined)
}
