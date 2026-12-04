'use client'

// ░▒▓ CREDITS — the rolling kind every game has (the owner, 1 Dec: "not about attribution manifest... every game has a
// real credits thing... rolling") ▓▒░
// The names roll up slowly; hovering holds them; with reduced motion they stand still. First the owner's words (the
// carbon dev, the inspiration, who we thank), then the makers of what ships, read from data/credits.json (one place to
// keep current), and at the very end "Licences": the full attribution list (CreditsTab), which several shipped packs
// require to stay reachable.

import { useMemo, useState } from 'react'
import creditsData from '../../../data/credits.json'
import { CreditsTab } from './CreditsTab'

interface Entry { title: string; author: string }

const CATEGORY_TITLE: Record<string, string> = {
  sound: 'Sound', textures: 'Textures', hdri: 'Skies', models: 'Models', avatars: 'Avatars', animations: 'Animations',
  fonts: 'Fonts', 'ai-generated-art': 'Pictures', libraries: 'Libraries', 'user-generated': '',
}

/** The opening, in the owner's words (1 Dec: 'We credit Moksha'; the name spelled by him on 4 Dec, docs/questions/2026-12-02_credits-mocha.md). */
const OPENING: Array<{ heading: string; lines: string[] }> = [
  { heading: 'Carbon dev', lines: ['Parzival'] },
  { heading: 'Inspiration', lines: ['Ready Player One, by Ernest Cline'] },
  { heading: 'We credit', lines: ['Moksha'] },
  { heading: 'We thank', lines: ['Alan Turing', 'The frontier labs', 'The hardworking people of Taiwan'] },
]

function makers(): Array<{ heading: string; lines: string[] }> {
  const categories = (creditsData as { categories?: Record<string, Entry[]> }).categories ?? {}
  return Object.entries(categories)
    .filter(([key]) => CATEGORY_TITLE[key] !== '')
    .map(([key, list]) => ({
      heading: CATEGORY_TITLE[key] ?? key,
      lines: list.map(entry => entry.author && !/^(None|Project owner)$/i.test(entry.author) ? `${entry.title} · ${entry.author}` : entry.title),
    }))
    .filter(section => section.lines.length > 0)
}

export function CreditsRoll() {
  const [licences, setLicences] = useState(false)
  const sections = useMemo(() => [...OPENING, ...makers()], [])
  if (licences) {
    return (
      <div data-credits-licences>
        <button type="button" onClick={() => setLicences(false)} className="mb-2 text-[11px] font-bold text-white/70 hover:text-white">← Credits</button>
        <CreditsTab />
      </div>
    )
  }
  return (
    <div>
    <div className="oasis-credits relative h-[380px] overflow-hidden rounded-md" data-credits-roll
      style={{ maskImage: 'linear-gradient(transparent, #000 14%, #000 86%, transparent)', WebkitMaskImage: 'linear-gradient(transparent, #000 14%, #000 86%, transparent)' }}>
      <style>{`
        @keyframes oasisCreditsRoll { from { transform: translateY(380px); } to { transform: translateY(-100%); } }
        .oasis-credits-track { animation: oasisCreditsRoll 60s linear infinite; }
        .oasis-credits:hover .oasis-credits-track { animation-play-state: paused; }
        @media (prefers-reduced-motion: reduce) { .oasis-credits-track { animation: none; } .oasis-credits { overflow-y: auto; } }
      `}</style>
      <div className="oasis-credits-track flex flex-col items-center gap-5 px-2 pb-8 text-center">
        <div className="text-[22px] font-black uppercase tracking-[0.3em]" style={{ color: '#f5c96a', textShadow: '0 0 18px rgba(245,201,106,0.45)' }}>The Oasis</div>
        {sections.map(section => (
          <div key={section.heading} className="flex flex-col items-center gap-1">
            <div className="text-[10px] font-black uppercase tracking-[0.26em]" style={{ color: '#3ef3e0' }}>{section.heading}</div>
            {section.lines.map(line => <div key={line} className="text-[13.5px] leading-snug text-white/90">{line}</div>)}
          </div>
        ))}
        <button type="button" onClick={() => setLicences(true)} className="mt-2 text-[11px] text-white/55 underline decoration-dotted underline-offset-2 hover:text-white" data-credits-licences-link>
          Licences
        </button>
      </div>
    </div>
    {/* Always reachable, not only when the roll reaches it. */}
    <div className="mt-1.5 text-right">
      <button type="button" onClick={() => setLicences(true)} className="text-[10.5px] text-white/45 underline decoration-dotted underline-offset-2 hover:text-white/80">Licences</button>
    </div>
    </div>
  )
}
