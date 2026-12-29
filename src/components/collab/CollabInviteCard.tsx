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
  if (list === undefined) return <div className="h-full w-full bg-[#05060a]" data-collab-invite-card="loading" />
  if (list !== 'off') {
    return (
      <div className="h-full w-full overflow-y-auto bg-[#05060a] bg-cover bg-center px-5 font-sans py-[max(24px,8vh)] text-white" data-collab-invite-card="start"
        style={{ backgroundImage: 'linear-gradient(rgba(5,6,10,0.72), rgba(5,6,10,0.86)), url(/ui/menu/tiles/continue.webp)' }}>
        <div className="mb-4 text-center text-[11px] font-black uppercase tracking-[0.24em] text-emerald-200/80">Oasis</div>
        <StartPage list={list} more={more} go={goThroughDoor} />
      </div>
    )
  }
  return (
    <div className="flex h-full w-full items-center justify-center bg-[#05060a] p-6 text-white" data-collab-invite-card="">
      <div className="max-w-md rounded-xl border border-white/10 bg-white/[0.04] px-6 py-7 text-center shadow-2xl">
        <div className="text-[11px] font-black uppercase tracking-[0.24em] text-emerald-200/80">Oasis Collab Room</div>
        <div className="mt-3 text-[20px] font-bold leading-snug">Ask your host for an invite link or scan the QR</div>
        <div className="mt-3 text-[13px] leading-relaxed text-white/55">
          A room opens only from its invite. The host finds it in their Oasis: World menu, Go Online.
        </div>
      </div>
    </div>
  )
}
