'use client'

import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { TRACKER_WORDS } from '@/lib/first-quests/copy'
import { replayFirstQuests } from '@/lib/first-quests/state'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'

import { getAgentEngineClient } from '@/lib/agent-engine-client'
import { relayFeedbackToDebugger } from '@/lib/feedback-relay'
import { useUILayer } from '@/lib/input-manager'
import { useOasisStore } from '@/store/oasisStore'
import { CreditsTab } from './CreditsTab'

type Tab = 'controls' | 'feedback' | 'credits'

const DEFAULT_POS = { x: 244, y: 328 }

function normalizeHelpPosition(value: unknown): { x: number; y: number } {
  if (!value || typeof value !== 'object') return DEFAULT_POS
  const pos = value as { x?: unknown; y?: unknown }
  if (typeof pos.x !== 'number' || typeof pos.y !== 'number') return DEFAULT_POS
  if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return DEFAULT_POS
  if (pos.x < 232) return DEFAULT_POS
  return { x: pos.x, y: pos.y }
}

interface ShortcutRow {
  keys: string[]
  action: string
  category: 'moving' | 'agents' | 'menus' | 'building'
}

// The keys as the code has them (checked 2026-11-23 with the agents who own input; the same list as /docs, Keys,
// website/docs/user-guide/keys.md: change both).
const SHORTCUTS: ShortcutRow[] = [
  { keys: ['W', 'A', 'S', 'D'], action: 'Walk (or the arrows)', category: 'moving' },
  { keys: ['Shift'], action: 'Run (hold)', category: 'moving' },
  { keys: ['Space'], action: 'Walk slowly (hold)', category: 'moving' },
  { keys: ['Space'], action: 'Mouse-look on / off (tap)', category: 'moving' },
  { keys: ['Left Click'], action: 'On the world: the mouse turns the view; Esc gives it back', category: 'moving' },
  { keys: ['Scroll'], action: 'Camera nearer / farther', category: 'moving' },
  { keys: ['C'], action: 'Camera: around a point, flying free, behind you', category: 'moving' },
  { keys: ['Q', 'E'], action: 'Up / down while flying free', category: 'moving' },
  { keys: ['E'], action: "Nearest agent's panel; again to close", category: 'agents' },
  { keys: ['F'], action: "Agent's full screen; again to close", category: 'agents' },
  { keys: ['T'], action: 'Next to an agent: talk (microphone on / off)', category: 'agents' },
  { keys: ['Ctrl', 'Space'], action: "Dictate into the open agent's box", category: 'agents' },
  { keys: ['Enter'], action: 'Send what is in the box', category: 'agents' },
  { keys: ['N'], action: 'Next agent that needs you', category: 'agents' },
  { keys: ['Delete'], action: 'Dismiss the open or selected agent (asks first)', category: 'agents' },
  { keys: ['Right Click'], action: 'On the ground: the selected agent walks there', category: 'agents' },
  { keys: ['M'], action: 'Main menu', category: 'menus' },
  { keys: ['Esc'], action: 'Close the topmost thing; with nothing open, the menu', category: 'menus' },
  { keys: ['B'], action: 'Spell book', category: 'menus' },
  { keys: ['F8'], action: 'Rest (away); any key wakes', category: 'menus' },
  { keys: ['Double Click'], action: 'An object: select it and open its fields', category: 'building' },
  { keys: ['R', 'T', 'Y'], action: 'Handles: move / turn / scale', category: 'building' },
  { keys: ['Delete'], action: 'Delete the selected object', category: 'building' },
  { keys: ['Ctrl', 'Z'], action: 'Undo (Ctrl+Y redo)', category: 'building' },
  { keys: ['Ctrl', 'C'], action: 'Copy (Ctrl+V pastes, then click where it goes)', category: 'building' },
  { keys: ['PgUp', 'PgDn'], action: 'Previous / next picture in the world', category: 'building' },
  { keys: ['Ctrl', 'Shift', 'P'], action: 'Panorama screenshot', category: 'building' },
]

const CATEGORY_LABELS: Record<ShortcutRow['category'], string> = {
  moving: 'Moving and the camera',
  agents: 'Agents',
  menus: 'Menus',
  building: 'Building',
}

const CATEGORY_ORDER: ShortcutRow['category'][] = ['moving', 'agents', 'menus', 'building']

function Kbd({ children }: { children: string }) {
  return (
    <span
      className="inline-block rounded px-1.5 py-0.5 text-[10px] font-mono font-bold leading-none max-[700px]:text-[9px]"
      style={{
        background: 'rgba(255,255,255,0.12)',
        border: '1px solid rgba(255,255,255,0.25)',
        color: '#f1f5f9',
        boxShadow: '0 1px 0 rgba(255,255,255,0.15)',
      }}
    >
      {children}
    </span>
  )
}

function ControlsTab() {
  return (
    <div className="space-y-3 max-[700px]:space-y-2">
      {CATEGORY_ORDER.map(cat => (
        <div key={cat}>
          <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-purple-300 max-[700px]:mb-1">
            {CATEGORY_LABELS[cat]}
          </div>
          <div className="space-y-1">
            {SHORTCUTS.filter(s => s.category === cat).map((shortcut, index) => (
              <div key={index} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
                <div className="flex items-center gap-1">
                  {shortcut.keys.map((key, keyIndex) => (
                    <span key={keyIndex} className="flex items-center gap-0.5">
                      {keyIndex > 0 && <span className="mx-0.5 text-[9px] text-gray-500">+</span>}
                      <Kbd>{key}</Kbd>
                    </span>
                  ))}
                </div>
                <span className="min-w-0 text-left text-[11px] text-gray-300 max-[700px]:text-[10px]">
                  {shortcut.action}
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/** Long dictated feedback fits (it used to stop at 2,000 characters, mid-sentence). */
const FEEDBACK_MAX_CHARS = 50_000

/** The feedback box keeps what you typed when you switch tabs or close Help. */
let feedbackDraft = ''

/** On the deployed Oasis, feedback goes where the main menu's Feedback tile sends it (the Innkeeper's doorman keeps
 *  each as a file and counts it in the daily line); /api/analytics/events drops user_feedback there (1 Dec). */
const HOSTED_FEEDBACK_MAX_CHARS = 2000

function FeedbackTab() {
  const activeWorldId = useOasisStore(state => state.activeWorldId)
  const hosted = useIsHostedOasis()
  const maxChars = hosted ? HOSTED_FEEDBACK_MAX_CHARS : FEEDBACK_MAX_CHARS
  const [errorLine, setErrorLine] = useState('')
  const [text, setTextState] = useState(() => feedbackDraft)
  const setText = (next: string) => {
    feedbackDraft = next
    setTextState(next)
  }
  const [sending, setSending] = useState(false)
  const [status, setStatus] = useState<'idle' | 'sent' | 'error'>('idle')
  const [relayed, setRelayed] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = text.trim()
    if (!trimmed || sending) return
    setSending(true)
    setStatus('idle')
    setRelayed(false)
    setErrorLine('')
    const path = typeof window !== 'undefined' ? window.location.pathname : ''
    if (hosted) {
      try {
        const response = await fetch('/api/demo/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: trimmed.slice(0, HOSTED_FEEDBACK_MAX_CHARS), device: isProbablyMobileDevice() ? 'phone' : 'desktop', worldId: activeWorldId || undefined }),
        })
        if (response.ok) { setText(''); setStatus('sent') }
        else {
          const body = (response.status === 429 || response.status === 400) ? await response.json().catch(() => ({})) as { error?: string } : {}
          setErrorLine(body.error || '')
          setStatus('error')
        }
      } catch {
        setStatus('error')
      } finally {
        setSending(false)
      }
      return
    }
    try {
      const response = await fetch('/api/analytics/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventType: 'user_feedback',
          worldId: activeWorldId,
          source: 'help_panel',
          metadata: {
            text: trimmed.slice(0, FEEDBACK_MAX_CHARS),
            path,
            userAgent: typeof window !== 'undefined' ? window.navigator.userAgent.slice(0, 220) : '',
          },
        }),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      setText('')
      setStatus('sent')
      // Saved. If the village has a Debugger agent, hand it the same words.
      const client = getAgentEngineClient()
      void relayFeedbackToDebugger(
        { worldId: activeWorldId, path, text: trimmed.slice(0, FEEDBACK_MAX_CHARS) },
        {
          agents: Object.values(useOasisStore.getState().agentEngine.agents),
          isOpen: client.isOpen,
          send: (agentId, message) => client.send(agentId, message),
        },
      ).then(result => setRelayed(result === 'sent'))
    } catch {
      setStatus('error')
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="text-[11px] leading-relaxed text-gray-300" data-feedback-line>
        {hosted
          ? 'It goes straight to the people building the Oasis.'
          // What really happens on an install (Debugger, 1 Dec): saved on this computer, handed to your own Debugger
          // villager if there is one; nothing leaves the machine.
          : <>Saved on this computer, and it wakes your Debugger villager if your village has one. If others would want the fix, tell your agent to send it as a pull request to <span className="font-mono text-gray-200">github.com/Parzival-Moksha/uploader</span>.</>}
      </div>
      <textarea
        value={text}
        onChange={event => {
          setText(event.target.value)
          if (status !== 'idle') setStatus('idle')
        }}
        rows={7}
        maxLength={maxChars}
        placeholder="Bugs and features"
        className="w-full resize-none rounded-lg border px-3 py-2 text-xs leading-5 outline-none"
        style={{
          borderColor: 'rgba(168,85,247,0.22)',
          background: 'rgba(15,23,42,0.72)',
          color: '#f8fafc',
        }}
      />
      <div className="flex items-center justify-between gap-3">
        <span className="text-[10px] text-gray-500">{text.length.toLocaleString()}/{maxChars.toLocaleString()}</span>
        <button
          type="submit"
          disabled={!text.trim() || sending}
          className="rounded-lg border px-3 py-2 text-[10px] font-bold uppercase tracking-[0.14em] transition disabled:opacity-45"
          style={{
            borderColor: 'rgba(34,211,238,0.28)',
            background: 'rgba(8,51,68,0.32)',
            color: '#cffafe',
          }}
        >
          {sending ? 'Sending' : 'Send'}
        </button>
      </div>
      {status === 'sent' && (
        <div className="text-[11px] text-emerald-300">{hosted ? 'Thank you: it reached us.' : relayed ? 'Sent. The Debugger is on it.' : 'Saved. Thank you.'}</div>
      )}
      {status === 'error' && <div className="text-[11px] text-rose-300">{errorLine || 'Could not send. Try again in a moment.'}</div>}
    </form>
  )
}

interface GlossaryEntry {
  term: string
  definition: string
  category: 'core' | 'social' | 'objects'
}

const GLOSSARY: GlossaryEntry[] = [
  { term: 'Conjure', definition: 'Generate a 3D model from a text prompt using an external asset pipeline.', category: 'core' },
  { term: 'Craft', definition: 'Generate a procedural scene from a text description using catalog objects and world primitives.', category: 'core' },
  { term: 'Catalog', definition: 'The built-in library of placeable 3D models and media objects.', category: 'core' },
  { term: 'Inspector', definition: 'The right-side object panel for transforms, materials, labels, media, animation, and deletion.', category: 'core' },
  { term: 'Wizard Console', definition: 'The main creation surface for advanced generation, assets, agents, and media.', category: 'core' },
  { term: 'Aura', definition: 'Reputation attached to a player or creator profile.', category: 'social' },
  { term: 'XP', definition: 'Experience gained through play, building, creation, and social actions.', category: 'social' },
  { term: 'Token Burn', definition: 'AI token usage from generation and agent interactions.', category: 'social' },
  { term: 'Visibility', definition: 'Private, unlisted, public, and sandbox rules controlling who can enter or edit a world.', category: 'social' },
  { term: 'Conjured Object', definition: 'An AI-generated GLB asset created from a prompt.', category: 'objects' },
  { term: 'Catalog Object', definition: 'A pre-made model from the Oasis library.', category: 'objects' },
  { term: 'Crafted Scene', definition: 'A grouped arrangement generated from a prompt and placed into the world.', category: 'objects' },
  { term: 'VRM Avatar', definition: 'A humanoid avatar format with animation, expressions, and spring-bone physics.', category: 'objects' },
  { term: 'IBL', definition: 'Image-based lighting used to light a scene with environment reflections.', category: 'objects' },
]

const GLOSSARY_CATEGORIES: { key: GlossaryEntry['category']; label: string }[] = [
  { key: 'core', label: 'Core Concepts' },
  { key: 'social', label: 'Social & Economy' },
  { key: 'objects', label: 'Object Types' },
]

function GlossaryTab() {
  const [expanded, setExpanded] = useState<string | null>(null)

  return (
    <div className="space-y-4">
      {GLOSSARY_CATEGORIES.map(({ key, label }) => (
        <div key={key}>
          <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-purple-300">{label}</div>
          <div className="space-y-1">
            {GLOSSARY.filter(entry => entry.category === key).map(entry => (
              <button
                key={entry.term}
                onClick={() => setExpanded(expanded === entry.term ? null : entry.term)}
                className="w-full rounded-lg p-2 text-left transition-all hover:bg-white/5"
                style={{
                  background: expanded === entry.term ? 'rgba(168,85,247,0.1)' : 'transparent',
                  border: `1px solid ${expanded === entry.term ? 'rgba(168,85,247,0.25)' : 'transparent'}`,
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-gray-100">{entry.term}</span>
                  <span
                    className="text-[10px] text-gray-500 transition-transform"
                    style={{ transform: expanded === entry.term ? 'rotate(90deg)' : 'none' }}
                  >
                    &gt;
                  </span>
                </div>
                {expanded === entry.term && (
                  <div className="mt-1.5 text-xs leading-relaxed text-gray-400">{entry.definition}</div>
                )}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

export function HelpPanel({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  useUILayer('help', isOpen)
  const [isMobile, setIsMobile] = useState(false)
  const [tab, setTab] = useState<Tab>('controls')
  const [position, setPosition] = useState(() => {
    if (typeof window === 'undefined') return DEFAULT_POS
    try {
      const saved = localStorage.getItem('oasis-help-pos')
      return saved ? normalizeHelpPosition(JSON.parse(saved)) : DEFAULT_POS
    } catch {
      return DEFAULT_POS
    }
  })
  const [isDragging, setIsDragging] = useState(false)
  const dragStart = useRef({ x: 0, y: 0 })

  const handleDragStart = useCallback((event: React.MouseEvent) => {
    if ((event.target as HTMLElement).closest('button')) return
    setIsDragging(true)
    dragStart.current = { x: event.clientX - position.x, y: event.clientY - position.y }
  }, [position])

  const handleDrag = useCallback((event: MouseEvent) => {
    if (!isDragging) return
    const next = { x: event.clientX - dragStart.current.x, y: event.clientY - dragStart.current.y }
    setPosition(next)
    try { localStorage.setItem('oasis-help-pos', JSON.stringify(next)) } catch {}
  }, [isDragging])

  const handleDragEnd = useCallback(() => setIsDragging(false), [])

  useEffect(() => {
    if (!isDragging) return
    document.addEventListener('mousemove', handleDrag)
    document.addEventListener('mouseup', handleDragEnd)
    return () => {
      document.removeEventListener('mousemove', handleDrag)
      document.removeEventListener('mouseup', handleDragEnd)
    }
  }, [isDragging, handleDrag, handleDragEnd])

  useEffect(() => {
    const update = () => setIsMobile(window.innerWidth <= 700)
    update()
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
    }
  }, [])

  // Help > Replay first quests (the installed Oasis only; the deployed demo has none).
  const hostedOasis = useIsHostedOasis()
  if (!isOpen) return null

  const tabs: { key: Tab; label: string }[] = [
    { key: 'controls', label: 'Controls' },
    { key: 'feedback', label: 'Bugs and features' },
    { key: 'credits', label: 'Credits' },
  ]

  return createPortal(
    <div
      className="fixed z-[calc(var(--z-menu)_+_10)] select-none"
      style={{
        left: isMobile ? 12 : position.x,
        top: isMobile ? 58 : position.y,
        width: isMobile ? 'calc(100vw - 24px)' : 320,
        maxWidth: 'calc(100vw - 24px)',
        opacity: 0.92,
      }}
    >
      <div
        className="overflow-hidden rounded-xl shadow-2xl"
        style={{
          background: 'rgba(0,0,0,0.92)',
          border: '1px solid rgba(168, 85, 247, 0.25)',
          boxShadow: '0 8px 40px rgba(0,0,0,0.8), 0 0 20px rgba(168, 85, 247, 0.1)',
        }}
      >
        <div
          className="flex cursor-move items-center justify-between px-3 py-2"
          onMouseDown={handleDragStart}
          style={{
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            background: 'rgba(168,85,247,0.05)',
          }}
        >
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-white">Help</span>
          </div>
          <button
            onClick={onClose}
            className="flex h-6 w-6 items-center justify-center rounded text-xs text-gray-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            x
          </button>
        </div>

        <div className="flex" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          {tabs.map(item => (
            <button
              key={item.key}
              onClick={() => setTab(item.key)}
              className="flex-1 px-2 py-2 text-[10px] font-medium transition-all"
              style={{
                background: tab === item.key ? 'rgba(168,85,247,0.15)' : 'transparent',
                color: tab === item.key ? '#d8b4fe' : '#9ca3af',
                borderBottom: tab === item.key ? '2px solid #a855f7' : '2px solid transparent',
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div
          className="overflow-y-auto p-3"
          style={{ maxHeight: isMobile ? 'calc(100vh - 156px)' : 'min(560px, calc(85vh - 124px))' }}
        >
          {tab === 'controls' && !hostedOasis && (
            <div className="mb-3 flex items-center justify-between gap-3 rounded-md border border-amber-200/25 bg-amber-200/5 px-2.5 py-2" data-help-replay-quests="">
              <span className="text-[11px] leading-snug text-white/75">{TRACKER_WORDS.replayHint}</span>
              <button type="button" onClick={() => { replayFirstQuests(); onClose() }} className="shrink-0 rounded border border-amber-200/45 px-2 py-1 text-[11px] font-bold text-amber-100 hover:bg-amber-200/10">
                {TRACKER_WORDS.replay}
              </button>
            </div>
          )}
          {tab === 'controls' && <ControlsTab />}
          {tab === 'feedback' && <FeedbackTab />}
          {tab === 'credits' && <CreditsTab />}
        </div>
      </div>
    </div>,
    document.body,
  )
}
