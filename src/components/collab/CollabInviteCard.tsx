'use client'

/**
 * The collab site without an invite (collab.04515.xyz, any path): one plain card and nothing else. No world, no spells,
 * no first quests, no New world, no share link, no chat (Hacker's unlisted-room boundary, 18 Dec: a stranger is never
 * dropped into anybody's room).
 *
 * While the room server lets visitors in by link, the card is the start page (24 Dec): a field for the code a host shows
 * in a hall, and the public worlds. Everything else about a room still needs its own invitation.
 */
import { useEffect, useState } from 'react'
import { goThroughDoor, readVisitWorlds, typedDoor, type VisitWorld, type VisitWorlds } from '@/lib/collab/start-page'
import { cleanText } from '../online/online-forms'
import { useKitStyle } from '../ui-kit'

const COLLAB_INVITE_CSS = `
/* Visible keyboard focus across all 4 themes on CollabInviteCard. */
[data-collab-invite-card] :is(input, button, a):focus-visible { outline: 2px solid #f0d78a; outline-offset: 2px; }
[data-collab-invite-card] input:is(:focus, :focus-visible) { box-shadow: 0 0 0 2px rgba(240, 215, 138, 0.34); }

/* ── Terminal ─────────────────────────────────────────────────────────────────────────────── */
[data-collab-invite-card][data-kit-style="terminal"] {
  background-color: #050b07 !important;
  color: #b8f8c8 !important;
  font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace !important;
}
[data-collab-invite-card="start"][data-kit-style="terminal"] {
  background-image: linear-gradient(rgba(4, 14, 8, 0.88), rgba(2, 7, 4, 0.96)), url(/ui/menu/tiles/continue.webp) !important;
}
[data-collab-invite-card][data-kit-style="terminal"] [data-collab-eyebrow] { color: #fbbf24 !important; }
[data-collab-invite-card][data-kit-style="terminal"] :is(p, [data-collab-muted]) { color: #86efac !important; }
[data-collab-invite-card][data-kit-style="terminal"] input {
  background: #030805 !important;
  border-color: #22c55e !important;
  border-radius: 0 !important;
  color: #dcfce7 !important;
}
[data-collab-invite-card][data-kit-style="terminal"] input:is(:focus, :focus-visible) {
  border-color: #fbbf24 !important;
  box-shadow: 0 0 0 2px rgba(251, 191, 36, 0.36) !important;
}
[data-collab-invite-card][data-kit-style="terminal"] button[type="submit"] {
  background: #22c55e !important;
  border-color: #86efac !important;
  border-radius: 0 !important;
  color: #041108 !important;
  font-weight: 800 !important;
}
[data-collab-invite-card][data-kit-style="terminal"] [data-visit-world],
[data-collab-invite-card][data-kit-style="terminal"] [data-collab-panel] {
  background: #07120a !important;
  border-color: rgba(34, 197, 94, 0.62) !important;
  border-radius: 0 !important;
  color: #b8f8c8 !important;
}
[data-collab-invite-card][data-kit-style="terminal"] :is(input, button, a):focus-visible { outline-color: #fbbf24; }

/* ── Parchment ────────────────────────────────────────────────────────────────────────────── */
[data-collab-invite-card][data-kit-style="parchment"] {
  background-color: #e9d9b6 !important;
  color: #241608 !important;
}
[data-collab-invite-card="start"][data-kit-style="parchment"] {
  background-image: linear-gradient(rgba(244, 234, 210, 0.91), rgba(232, 216, 181, 0.96)), url(/ui/menu/tiles/continue.webp) !important;
}
[data-collab-invite-card][data-kit-style="parchment"] [data-collab-eyebrow] { color: #7c2d12 !important; }
[data-collab-invite-card][data-kit-style="parchment"] :is(p, [class*="text-white/"], [data-collab-muted]) { color: #4a3216 !important; }
[data-collab-invite-card][data-kit-style="parchment"] input {
  background: #fbf4e3 !important;
  border-color: rgba(110, 74, 34, 0.58) !important;
  color: #241608 !important;
  caret-color: #241608 !important;
}
[data-collab-invite-card][data-kit-style="parchment"] input::placeholder { color: #7a5c38 !important; }
[data-collab-invite-card][data-kit-style="parchment"] input:is(:focus, :focus-visible) {
  border-color: #9a3412 !important;
  box-shadow: 0 0 0 2px rgba(154, 52, 18, 0.34) !important;
}
[data-collab-invite-card][data-kit-style="parchment"] button[type="submit"] {
  background: #14532d !important;
  border-color: #052e16 !important;
  color: #f4fbf6 !important;
}
[data-collab-invite-card][data-kit-style="parchment"] [data-visit-world],
[data-collab-invite-card][data-kit-style="parchment"] [data-collab-panel] {
  background: rgba(247, 239, 218, 0.92) !important;
  border-color: rgba(110, 74, 34, 0.48) !important;
  color: #241608 !important;
}
[data-collab-invite-card][data-kit-style="parchment"] [data-open-door] {
  background: rgba(180, 83, 9, 0.14) !important;
  border-color: #b45309 !important;
  color: #241608 !important;
}
[data-collab-invite-card][data-kit-style="parchment"] [class*="text-emerald-200"] { color: #065f46 !important; }
[data-collab-invite-card][data-kit-style="parchment"] :is(input, button, a):focus-visible { outline-color: #9a3412; }

/* ── Glass ────────────────────────────────────────────────────────────────────────────────── */
[data-collab-invite-card][data-kit-style="glass"] {
  background-color: #07101c !important;
  color: #eef7ff !important;
}
[data-collab-invite-card="start"][data-kit-style="glass"] {
  background-image: linear-gradient(rgba(8, 16, 30, 0.78), rgba(4, 9, 18, 0.9)), url(/ui/menu/tiles/continue.webp) !important;
}
[data-collab-invite-card][data-kit-style="glass"] [data-collab-eyebrow] { color: #b8e3ff !important; }
[data-collab-invite-card][data-kit-style="glass"] :is(p, [data-collab-muted]) { color: rgba(220, 238, 255, 0.84) !important; }
[data-collab-invite-card][data-kit-style="glass"] input {
  background: rgba(10, 18, 30, 0.84) !important;
  border-color: rgba(165, 220, 255, 0.42) !important;
  color: #eef7ff !important;
}
[data-collab-invite-card][data-kit-style="glass"] input:is(:focus, :focus-visible) {
  border-color: rgba(143, 211, 255, 0.92) !important;
  box-shadow: 0 0 0 2px rgba(143, 211, 255, 0.36) !important;
}
[data-collab-invite-card][data-kit-style="glass"] button[type="submit"] {
  background: rgba(56, 132, 196, 0.42) !important;
  border-color: rgba(143, 211, 255, 0.72) !important;
  color: #f5fbff !important;
}
[data-collab-invite-card][data-kit-style="glass"] [data-visit-world],
[data-collab-invite-card][data-kit-style="glass"] [data-collab-panel] {
  background: rgba(12, 20, 32, 0.86) !important;
  border-color: rgba(165, 220, 255, 0.36) !important;
  color: #eef7ff !important;
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}
[data-collab-invite-card][data-kit-style="glass"] :is(input, button, a):focus-visible { outline-color: #8fd3ff; }
`

/** The one door that is always open: the deployed Oasis's first world. For whoever came without a code (Onlin0r, 26 Dec, played as a stranger). */
const OPEN_DOOR = 'https://demo.04515.xyz/'

const NO_STORAGE = 'This browser keeps nothing for this page, so it cannot take you there. Allow site data, or open the link you were sent.'

export function StartPage({ list, more, go }: {
  /** Null: the public worlds did not come. */
  list: VisitWorlds | null
  more: () => void
  go: (link: Parameters<typeof goThroughDoor>[0]) => boolean
}) {
  const [text, setText] = useState('')
  const [line, say] = useState('')
  const enter = (link: Parameters<typeof go>[0]) => { if (!go(link)) say(NO_STORAGE) }
  return (
    <div className="mx-auto w-full max-w-xl" data-collab-start-page="">
      <h1 className="text-center text-[24px] font-bold leading-snug">Which world are you going to?</h1>
      <p className="mt-2 text-center text-[15px] leading-relaxed text-white/80">3D worlds that people open to each other. You walk in with this browser and can talk to whoever is there. Nothing to install.</p>
      <form className="mt-6" autoComplete="off" onSubmit={event => {
        event.preventDefault()
        const door = typedDoor(text)
        if (!door) { say('A code has six letters and numbers.'); return }
        if ('hash' in door) { window.location.hash = door.hash; window.location.reload(); return }
        enter(door.link)
      }}>
        <label className="block text-[15px] font-bold" htmlFor="collab-code">Type the code</label>
        <div className="mt-2 flex gap-2">
          <input id="collab-code" value={text} onChange={event => { setText(event.target.value); say('') }} placeholder="ABC 234" autoFocus
            autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} maxLength={200} aria-invalid={line !== ''} aria-describedby="collab-code-line"
            className="min-w-0 flex-1 rounded-lg border border-white/25 bg-white/[0.08] px-4 py-3 font-mono text-[28px] uppercase tracking-[0.12em] text-white outline-none placeholder:text-white/30 focus:border-emerald-200/70" />
          <button type="submit" disabled={!text.trim()} className="rounded-lg border border-emerald-200/40 bg-emerald-900/60 px-5 text-[17px] font-bold text-emerald-50 disabled:opacity-45">Go in</button>
        </div>
        <div id="collab-code-line" role="status" className="mt-2 min-h-[20px] text-[14px] text-white/75">{line}</div>
      </form>
      <h2 className="mt-4 text-[15px] font-bold">Public worlds</h2>
      {!list ? <p className="mt-2 text-[14px] text-white/70">The list did not load. A code still works.</p>
        : !list.worlds.length ? <p className="mt-2 text-[14px] text-white/70">None is open right now.</p>
          : <ul className="mt-2 space-y-2">{list.worlds.map((w: VisitWorld) => (
            <li key={w.id}>
              <button type="button" data-visit-world={w.id} onClick={() => enter({ world: w.id })}
                className="flex w-full items-center gap-3 rounded-lg border border-white/20 bg-white/[0.05] px-4 py-3 text-left hover:border-emerald-200/50">
                <span aria-hidden="true" className="text-[22px]">{cleanText(w.icon || '🌍', 8)}</span>
                <span className="min-w-0 flex-1">
                <span className="block break-words text-[17px] font-bold" data-visit-world-name="">{cleanText(w.name, 64)}</span>
                <span className="block text-[13px] text-white/70">{[w.hasPassword && 'Password', w.live > 0 ? `${w.live} here` : 'Nobody there now'].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            </li>
          ))}</ul>}
      {list?.next != null && <button type="button" onClick={more} className="mt-3 text-[14px] font-bold text-emerald-200 underline">More worlds</button>}
      <h2 className="mt-6 text-[15px] font-bold">No code?</h2>
      <a href={OPEN_DOOR} data-open-door="" className="mt-2 flex w-full items-center gap-3 rounded-lg border border-[#e0b45c]/50 bg-[#3a2508]/60 px-4 py-3 hover:border-[#f5d68a]">
        <span aria-hidden="true" className="text-[22px]">🌅</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-bold">The Sun&rsquo;s Keyhole</span>
          <span className="block text-[14px] text-white/75">Always open: walk, build and cast spells.</span>
        </span>
      </a>
    </div>
  )
}

export function CollabInviteCard() {
  const kit = useKitStyle()
  const [list, setList] = useState<VisitWorlds | 'off' | null | undefined>(undefined)
  useEffect(() => {
    let gone = false
    void readVisitWorlds().then(got => { if (!gone) setList(got) })
    return () => { gone = true }
  }, [])
  const more = () => {
    if (!list || list === 'off' || list.next === null) return
    void readVisitWorlds(list.next).then(got => {
      if (!got || got === 'off') return
      setList(old => old && old !== 'off' && old.next === list.next
        ? { worlds: [...old.worlds, ...got.worlds.filter(w => !old.worlds.some(o => o.id === w.id))], next: got.next } : old)
    })
  }
  if (list === undefined) return <div className="h-full w-full bg-[#05060a]" data-collab-invite-card="loading" data-kit-style={kit} />
  if (list !== 'off') {
    return (
      <div className="h-full w-full overflow-y-auto bg-[#05060a] bg-cover bg-center px-5 font-sans py-[max(24px,8vh)] text-white" data-collab-invite-card="start" data-kit-style={kit}
        style={{ backgroundImage: 'linear-gradient(rgba(5,6,10,0.72), rgba(5,6,10,0.86)), url(/ui/menu/tiles/continue.webp)' }}>
        <style>{COLLAB_INVITE_CSS}</style>
        <div data-collab-eyebrow="" className="mb-4 text-center text-[11px] font-black uppercase tracking-[0.24em] text-emerald-200/80">Oasis</div>
        <StartPage list={list} more={more} go={goThroughDoor} />
      </div>
    )
  }
  return (
    <div className="flex h-full w-full items-center justify-center bg-[#05060a] p-6 text-white" data-collab-invite-card="" data-kit-style={kit}>
      <style>{COLLAB_INVITE_CSS}</style>
      <div data-collab-panel="" className="max-w-md rounded-xl border border-white/10 bg-white/[0.04] px-6 py-7 text-center shadow-2xl">
        <div data-collab-eyebrow="" className="text-[11px] font-black uppercase tracking-[0.24em] text-emerald-200/80">Oasis Collab Room</div>
        <div className="mt-3 text-[20px] font-bold leading-snug">Ask your host for an invite link or scan the QR</div>
        <div data-collab-muted="" className="mt-3 text-[13px] leading-relaxed text-white/55">
          A room opens only from its invite. The host finds it in their Oasis: World menu, Go Online.
        </div>
      </div>
    </div>
  )
}
