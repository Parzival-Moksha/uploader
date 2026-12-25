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
    <div className="fixed inset-0 z-[9000] flex items-center justify-center bg-[#05060a] p-6 text-white" data-ui-panel="" data-collab-joining={failed ? 'failed' : question ? 'question' : status}>
      <div className="max-w-md text-center">
        <div className="text-[11px] font-black uppercase tracking-[0.24em] text-emerald-200/80">{visitor ? 'Oasis World' : 'Oasis Collab Room'}</div>
        <div className="mt-3 text-[20px] font-bold leading-snug" role="status">
          {failed ? (message || 'This invite link no longer works. Ask your host for a new one.')
            : question ? visitQuestionLine(question, waitSec)
              : visitor ? 'Opening the world…' : 'Joining the host\u2019s world…'}
        </div>
        {/* The bare address: a field for another code, and the public worlds. */}
        {failed && visitor && <button type="button" data-collab-start="" onClick={() => window.location.replace(window.location.pathname || '/')}
          className="mt-5 rounded-lg border border-emerald-200/40 bg-emerald-900/60 px-4 py-2 text-[15px] font-bold text-emerald-50">Go to the start page</button>}
        {!failed && question && <Question key={question} question={question} />}
        {!failed && !question && message && <div className="mt-2 text-[13px] text-white/55">{message}</div>}
        {visitor && !failed && <div className="mt-6 text-[13px] text-white/70" data-own-oasis="">{OWN_OASIS_LINE}</div>}
      </div>
    </div>
  )
}
