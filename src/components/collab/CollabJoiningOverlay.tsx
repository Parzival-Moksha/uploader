'use client'

/**
 * A Collab Room guest sees "Joining" until the host's world is in (never the default world that loads under it),
 * then the host's world. If the room refuses or ends before that, the overlay says why and offers nothing else.
 *
 * A visitor by link sees the same screen: it asks for the password where the world has one, says what to wait for where
 * the door is shut for a while, and comes back with the reason when the visit is over (visit-lines.ts).
 */
import { useState } from 'react'
import { useCollabSession } from '@/lib/collab/collab-session'
import { useUILayer } from '@/lib/input-manager'
import { OWN_OASIS_LINE, visitQuestionLine, type VisitQuestion } from '@/lib/collab/visit-lines'
import { useKitStyle } from '../ui-kit'

const COLLAB_JOINING_CSS = `
/* Visible keyboard focus across all 4 themes on CollabJoiningOverlay. */
[data-collab-joining] :is(input, button):focus-visible { outline: 2px solid #f0d78a; outline-offset: 2px; }
[data-collab-joining] input:is(:focus, :focus-visible) { box-shadow: 0 0 0 2px rgba(240, 215, 138, 0.34); }

/* ── Terminal ─────────────────────────────────────────────────────────────────────────────── */
[data-collab-joining][data-kit-style="terminal"] {
  background-color: #040906 !important;
  color: #b8f8c8 !important;
  font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace !important;
}
[data-collab-joining][data-kit-style="terminal"] [data-collab-joining-card] {
  background: #050b07 !important;
  border: 1px solid #22c55e !important;
  border-radius: 0;
  padding: 28px 24px;
  box-shadow: 0 18px 44px rgba(0, 0, 0, 0.78), inset 0 0 0 1px rgba(34, 197, 94, 0.22);
}
[data-collab-joining][data-kit-style="terminal"] [data-collab-eyebrow] { color: #fbbf24 !important; }
[data-collab-joining][data-kit-style="terminal"] :is([data-collab-muted], [data-own-oasis]) { color: #86efac !important; }
[data-collab-joining][data-kit-style="terminal"] input {
  background: #030805 !important;
  border-color: #22c55e !important;
  border-radius: 0 !important;
  color: #dcfce7 !important;
  caret-color: #4ade80 !important;
}
[data-collab-joining][data-kit-style="terminal"] input::placeholder { color: rgba(134, 239, 172, 0.56) !important; }
[data-collab-joining][data-kit-style="terminal"] input:is(:focus, :focus-visible) {
  border-color: #fbbf24 !important;
  box-shadow: 0 0 0 2px rgba(251, 191, 36, 0.38) !important;
}
[data-collab-joining][data-kit-style="terminal"] button {
  background: #22c55e !important;
  border-color: #86efac !important;
  border-radius: 0 !important;
  color: #041108 !important;
  font-weight: 800 !important;
}
[data-collab-joining][data-kit-style="terminal"] :is(input, button):focus-visible { outline-color: #fbbf24; }

/* ── Parchment ────────────────────────────────────────────────────────────────────────────── */
[data-collab-joining][data-kit-style="parchment"] {
  background-color: #e9d9b6 !important;
  color: #241608 !important;
}
[data-collab-joining][data-kit-style="parchment"] [data-collab-joining-card] {
  background: rgba(247, 239, 218, 0.96) !important;
  border: 1px solid rgba(110, 74, 34, 0.52) !important;
  border-radius: 10px;
  padding: 28px 24px;
  box-shadow: 0 14px 36px rgba(60, 35, 10, 0.22);
}
[data-collab-joining][data-kit-style="parchment"] [data-collab-eyebrow] { color: #7c2d12 !important; }
[data-collab-joining][data-kit-style="parchment"] [data-collab-status] { color: #241608 !important; }
[data-collab-joining][data-kit-style="parchment"] :is([data-collab-muted], [data-own-oasis], [class*="text-white/"]) { color: #4a3216 !important; }
[data-collab-joining][data-kit-style="parchment"] input {
  background: #fbf4e3 !important;
  border-color: rgba(110, 74, 34, 0.62) !important;
  color: #241608 !important;
  caret-color: #241608 !important;
}
[data-collab-joining][data-kit-style="parchment"] input::placeholder { color: #7a5c38 !important; }
[data-collab-joining][data-kit-style="parchment"] input:is(:focus, :focus-visible) {
  border-color: #9a3412 !important;
  box-shadow: 0 0 0 2px rgba(154, 52, 18, 0.36) !important;
}
[data-collab-joining][data-kit-style="parchment"] button {
  background: #14532d !important;
  border-color: #052e16 !important;
  color: #f4fbf6 !important;
}
[data-collab-joining][data-kit-style="parchment"] :is(input, button):focus-visible { outline-color: #9a3412; }

/* ── Glass ────────────────────────────────────────────────────────────────────────────────── */
[data-collab-joining][data-kit-style="glass"] {
  background-color: #07101c !important;
  background-image: radial-gradient(ellipse at center, rgba(24, 52, 86, 0.42), rgba(5, 10, 20, 0.94)) !important;
  color: #eef7ff !important;
}
[data-collab-joining][data-kit-style="glass"] [data-collab-joining-card] {
  background: rgba(12, 20, 32, 0.86) !important;
  border: 1px solid rgba(165, 220, 255, 0.38) !important;
  border-radius: 14px;
  padding: 28px 24px;
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}
[data-collab-joining][data-kit-style="glass"] [data-collab-eyebrow] { color: #b8e3ff !important; }
[data-collab-joining][data-kit-style="glass"] :is([data-collab-muted], [data-own-oasis]) { color: rgba(220, 238, 255, 0.86) !important; }
[data-collab-joining][data-kit-style="glass"] input {
  background: rgba(10, 18, 30, 0.88) !important;
  border-color: rgba(165, 220, 255, 0.46) !important;
  color: #eef7ff !important;
  caret-color: #eef7ff !important;
}
[data-collab-joining][data-kit-style="glass"] input::placeholder { color: rgba(196, 226, 252, 0.58) !important; }
[data-collab-joining][data-kit-style="glass"] input:is(:focus, :focus-visible) {
  border-color: rgba(143, 211, 255, 0.94) !important;
  box-shadow: 0 0 0 2px rgba(143, 211, 255, 0.38) !important;
}
[data-collab-joining][data-kit-style="glass"] button {
  background: rgba(56, 132, 196, 0.44) !important;
  border-color: rgba(143, 211, 255, 0.74) !important;
  color: #f5fbff !important;
}
[data-collab-joining][data-kit-style="glass"] :is(input, button):focus-visible { outline-color: #8fd3ff; }
`

function Question({ question }: { question: VisitQuestion }) {
  const answer = useCollabSession(s => s.answerVisit)
  const [password, setPassword] = useState('')
  const secret = question === 'password' || question === 'wrong'
  return (
    <form
      autoComplete="off"
      className="mt-5 flex justify-center gap-2"
      data-collab-visit-question={question}
      onSubmit={event => {
        event.preventDefault()
        if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
          document.activeElement.blur()
        }
        answer(secret ? password.normalize('NFKC') : undefined)
      }}
    >
      {secret && <input
        type="password" autoFocus autoComplete="off" maxLength={256} aria-label="Password of this world" placeholder="Password" value={password}
        onChange={event => setPassword(event.target.value)}
        className="min-w-0 flex-1 rounded-lg border border-white/20 bg-white/[0.08] px-3 py-2 text-[16px] text-white outline-none placeholder:text-white/45 focus:border-emerald-200/70"
      />}
      <button type="submit" disabled={secret && !password} className="rounded-lg border border-emerald-200/40 bg-emerald-900/60 px-4 py-2 text-[15px] font-bold text-emerald-50 disabled:opacity-45">
        {secret ? 'Come in' : 'Try again'}
      </button>
    </form>
  )
}

export function CollabJoiningOverlay() {
  const kit = useKitStyle()
  const worldIn = useCollabSession(s => s.guestWorldIn)
  const role = useCollabSession(s => s.role)
  const status = useCollabSession(s => s.status)
  const message = useCollabSession(s => s.message)
  const visitor = useCollabSession(s => s.visitor)
  const question = useCollabSession(s => s.visitQuestion)
  const waitSec = useCollabSession(s => s.visitWaitSec)
  const failed = role !== 'guest'
  const shown = !(worldIn && !(visitor && (failed || question)))
  // Register as an active UI layer while shown so dismissing the password/joining overlay pops back to third-person instead of leaving inputState stuck in ui-focused (ESC mode).
  useUILayer('collab-joining', shown)
  if (!shown) return null
  return (
    <div className="fixed inset-0 z-[9000] flex items-center justify-center bg-[#05060a] p-6 text-white" data-ui-panel="" data-collab-joining={failed ? 'failed' : question ? 'question' : status} data-kit-style={kit}>
      <style>{COLLAB_JOINING_CSS}</style>
      <div className="max-w-md text-center" data-collab-joining-card="">
        <div data-collab-eyebrow="" className="text-[11px] font-black uppercase tracking-[0.24em] text-emerald-200/80">{visitor ? 'Oasis World' : 'Oasis Collab Room'}</div>
        <div data-collab-status="" className="mt-3 text-[20px] font-bold leading-snug" role="status">
          {failed ? (message || 'This invite link no longer works. Ask your host for a new one.')
            : question ? visitQuestionLine(question, waitSec)
              : visitor ? 'Opening the world…' : 'Joining the host\u2019s world…'}
        </div>
        {/* The bare address: a field for another code, and the public worlds. */}
        {failed && visitor && <button type="button" data-collab-start="" onClick={() => window.location.replace(window.location.pathname || '/')}
          className="mt-5 rounded-lg border border-emerald-200/40 bg-emerald-900/60 px-4 py-2 text-[15px] font-bold text-emerald-50">Go to the start page</button>}
        {!failed && question && <Question key={question} question={question} />}
        {!failed && !question && message && <div data-collab-muted="" className="mt-2 text-[13px] text-white/55">{message}</div>}
        {visitor && !failed && <div className="mt-6 text-[13px] text-white/70" data-own-oasis="">{OWN_OASIS_LINE}</div>}
      </div>
    </div>
  )
}
