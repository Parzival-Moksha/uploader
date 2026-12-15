'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type SyntheticEvent } from 'react'
import type { AgentWindow } from '../../lib/agent-window-types'
import { useOasisStore } from '../../store/oasisStore'
import { browserFrameSandbox, normalizeBrowserSurfaceUrl } from '../../lib/browser-surface'
import { sameOasisPath } from '../../lib/browser-window-focus'
import { BROWSER_ADDRESS_FOCUS_EVENT, takePlacedBrowserWindow } from '../../lib/browser-window-arrival'

const BROWSER_WELCOME_HTML = `
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <style>
      :root {
        color-scheme: dark;
        font-family: "Segoe UI", system-ui, sans-serif;
      }
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background:
          radial-gradient(circle at top, rgba(56, 189, 248, 0.18), transparent 46%),
          linear-gradient(180deg, #020617 0%, #08111f 55%, #030712 100%);
        color: #dbeafe;
      }
      main {
        max-width: 540px;
        padding: 24px;
        border: 1px solid rgba(148, 163, 184, 0.2);
        border-radius: 18px;
        background: rgba(2, 6, 23, 0.78);
        box-shadow: 0 24px 60px rgba(2, 6, 23, 0.45);
      }
      h1 {
        margin: 0 0 10px;
        font-size: 28px;
      }
      p {
        margin: 0 0 12px;
        line-height: 1.55;
        color: #cbd5e1;
      }
      code {
        color: #7dd3fc;
      }
    </style>
  </head>
  <body>
    <main>
      <h1>Browser Surface</h1>
      <p>Paste a URL into the bar above and hit Enter.</p>
      <p>Local Oasis routes like <code>/roadmap</code> also work.</p>
    </main>
  </body>
</html>
`

function stopBubble(event: SyntheticEvent) {
  event.stopPropagation()
}

export function BrowserWindowContent({ win }: { win: AgentWindow }) {
  const updateAgentWindow = useOasisStore(s => s.updateAgentWindow)
  const addressInputRef = useRef<HTMLInputElement | null>(null)
  const [reloadNonce, setReloadNonce] = useState(0)
  const [urlDraft, setUrlDraft] = useState(win.surfaceUrl ?? '')
  const [historyStack, setHistoryStack] = useState<string[]>([])
  const [historyIndex, setHistoryIndex] = useState(-1)

  const normalizedUrl = useMemo(() => normalizeBrowserSurfaceUrl(win.surfaceUrl), [win.surfaceUrl])
  // This Oasis under another local name (localhost vs 127.0.0.1) loads as a path: same origin, so its Esc is heard.
  const frameUrl = useMemo(() => (normalizedUrl && typeof window !== 'undefined' ? sameOasisPath(normalizedUrl, window.location) : normalizedUrl), [normalizedUrl])
  const frameSandbox = useMemo(() => browserFrameSandbox(frameUrl, typeof window !== 'undefined' ? window.location : null), [frameUrl])

  useEffect(() => {
    setUrlDraft(win.surfaceUrl ?? '')
  }, [win.surfaceUrl])

  useEffect(() => {
    if (normalizedUrl || !addressInputRef.current) return
    addressInputRef.current.focus()
    addressInputRef.current.select()
  }, [normalizedUrl, win.id])

  // Just placed by him: once the store has zoomed into it (as E does), the cursor goes to the address bar (the owner,
  // 1 Dec; lib/browser-window-arrival.ts). The ask may come before this window is drawn in its focused view.
  useEffect(() => {
    const focusAddress = () => {
      let tries = 0
      const go = () => {
        const input = addressInputRef.current
        if (input && input.isConnected) { input.focus({ preventScroll: true }); input.select(); return }
        if (++tries < 30) requestAnimationFrame(go)
      }
      requestAnimationFrame(go)
    }
    const onAsk = (event: Event) => {
      if ((event as CustomEvent<{ id?: string }>).detail?.id !== win.id) return
      if (takePlacedBrowserWindow(win.id)) focusAddress()
    }
    window.addEventListener(BROWSER_ADDRESS_FOCUS_EVENT, onAsk)
    if (useOasisStore.getState().focusedAgentWindowId === win.id && takePlacedBrowserWindow(win.id)) focusAddress()
    return () => window.removeEventListener(BROWSER_ADDRESS_FOCUS_EVENT, onAsk)
  }, [win.id])

  useEffect(() => {
    if (!normalizedUrl) {
      setHistoryStack([])
      setHistoryIndex(-1)
      return
    }

    setHistoryStack(prev => {
      if (prev.length > 0 && prev[historyIndex] === normalizedUrl) return prev
      if (prev[prev.length - 1] === normalizedUrl) {
        setHistoryIndex(prev.length - 1)
        return prev
      }
      const next = historyIndex >= 0 ? prev.slice(0, historyIndex + 1) : prev.slice()
      next.push(normalizedUrl)
      setHistoryIndex(next.length - 1)
      return next
    })
  }, [historyIndex, normalizedUrl])

  const commitUrl = useCallback((nextRaw?: string) => {
    const nextNormalized = normalizeBrowserSurfaceUrl(nextRaw ?? urlDraft)
    updateAgentWindow(win.id, { surfaceUrl: nextNormalized || undefined })
    setUrlDraft(nextNormalized)
    if (nextNormalized) {
      setHistoryStack(prev => {
        const next = historyIndex >= 0 ? prev.slice(0, historyIndex + 1) : prev.slice()
        if (next[next.length - 1] !== nextNormalized) next.push(nextNormalized)
        setHistoryIndex(next.length - 1)
        return next
      })
    }
  }, [historyIndex, updateAgentWindow, urlDraft, win.id])

  const navigateHistory = useCallback((direction: -1 | 1) => {
    setHistoryIndex(currentIndex => {
      const nextIndex = currentIndex + direction
      if (nextIndex < 0 || nextIndex >= historyStack.length) return currentIndex
      const nextUrl = historyStack[nextIndex]
      updateAgentWindow(win.id, { surfaceUrl: nextUrl || undefined })
      setUrlDraft(nextUrl)
      return nextIndex
    })
  }, [historyStack, updateAgentWindow, win.id])

  const openHome = useCallback(() => {
    updateAgentWindow(win.id, { surfaceUrl: undefined })
    setUrlDraft('')
  }, [updateAgentWindow, win.id])

  const handleAddressFocus = useCallback((event: SyntheticEvent<HTMLInputElement>) => {
    stopBubble(event)
    const input = event.currentTarget
    requestAnimationFrame(() => {
      input.select()
    })
  }, [])

  const handleAddressKeyDown = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation()
    if (event.key !== 'Enter') return
    event.preventDefault()
    commitUrl()
  }, [commitUrl])

  return (
    <div className="flex h-full flex-col overflow-hidden bg-slate-950 text-slate-100">
      <div
        className="border-b border-white/10 bg-slate-900/95 px-3 py-2"
        onPointerDown={stopBubble}
        onPointerDownCapture={stopBubble}
        onPointerUp={stopBubble}
        onMouseDown={stopBubble}
        onClick={stopBubble}
        onDoubleClick={stopBubble}
        onWheel={stopBubble}
      >
        <div className="flex items-center gap-2">
          <button
            onClick={() => navigateHistory(-1)}
            disabled={historyIndex <= 0}
            className="rounded-lg border border-white/10 px-2 py-1 text-[10px] font-mono text-slate-300 transition-colors hover:border-sky-400/30 hover:text-sky-200 disabled:cursor-not-allowed disabled:opacity-35"
            title="Back"
          >
            back
          </button>
          <button
            onClick={() => navigateHistory(1)}
            disabled={historyIndex < 0 || historyIndex >= historyStack.length - 1}
            className="rounded-lg border border-white/10 px-2 py-1 text-[10px] font-mono text-slate-300 transition-colors hover:border-sky-400/30 hover:text-sky-200 disabled:cursor-not-allowed disabled:opacity-35"
            title="Forward"
          >
            next
          </button>
          <button
            onClick={openHome}
            className="rounded-lg border border-white/10 px-2 py-1 text-[10px] font-mono text-slate-300 transition-colors hover:border-sky-400/30 hover:text-sky-200"
            title="Home"
          >
            home
          </button>
          <form
            className="flex min-w-0 flex-1 items-center gap-2"
            onSubmit={e => {
              e.preventDefault()
              e.stopPropagation()
              commitUrl()
            }}
          >
            <input
              ref={addressInputRef}
              value={urlDraft}
              onChange={e => setUrlDraft(e.target.value)}
              onFocus={handleAddressFocus}
              onClick={stopBubble}
              onPointerDown={stopBubble}
              onPointerDownCapture={stopBubble}
              onKeyDown={handleAddressKeyDown}
              onKeyUp={stopBubble}
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="off"
              placeholder="https://example.com or /local-route"
              className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/35 px-3 py-2 text-[12px] text-slate-100 outline-none placeholder:text-slate-500 focus:border-sky-400/40"
            />
            <button
              type="submit"
              className="rounded-lg border border-white/10 px-2 py-1 text-[10px] font-mono text-slate-300 transition-colors hover:border-sky-400/30 hover:text-sky-200"
            >
              go
            </button>
          </form>
          <button
            onClick={() => setReloadNonce(value => value + 1)}
            className="rounded-lg border border-white/10 px-2 py-1 text-[10px] font-mono text-slate-300 transition-colors hover:border-sky-400/30 hover:text-sky-200"
            title="Reload"
          >
            reload
          </button>
        </div>
      </div>

      <div className="relative flex-1 overflow-hidden" onPointerDown={stopBubble}>
        <iframe
          key={`${normalizedUrl || 'welcome'}-${reloadNonce}`}
          // BrowserWindowFocus finds the page by this (its Esc, the keyboard, the wheel while the window is focused).
          data-browser-window={win.id}
          src={frameUrl || undefined}
          srcDoc={normalizedUrl ? undefined : BROWSER_WELCOME_HTML}
          title={win.label || 'Browser Surface'}
          allow="autoplay; fullscreen; clipboard-read; clipboard-write"
          referrerPolicy="no-referrer"
          // Every frame a window shows runs sandboxed: scripts, forms and popups, never this site's origin, the
          // Oasis's own paths and the welcome page included, so an HTML file dropped under public/ cannot run as the
          // owner (Merge Goat and Anorak, 28 Nov). An https site on the open web runs as itself (its own storage),
          // never as the Oasis: browserFrameSandbox in src/lib/browser-surface.ts.
          sandbox={frameSandbox}
          className="h-full w-full border-0 bg-slate-950"
        />
      </div>
    </div>
  )
}
