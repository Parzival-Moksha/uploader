'use client'

// ░▒▓ LOCAL ACADEMY PLAY SHEET — lazy-loaded wrapper mounting AcademyPlay inside AcademySheet ▓▒░
// Loaded via next/dynamic from VillageAcademyReader.tsx so Scene.tsx / VillageHud.tsx never bundle
// AcademyPlay.tsx or academy-public-catalog.json on initial page load.

import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import { KitPanel } from '../ui-kit'
import { ACADEMY_PLAY_TITLES } from '../../lib/village/academy-play'
import {
  LOCAL_PLAY_IDS,
  localPlayBrowserTrainee,
  localPlayNext,
  localPlayPaths,
  localPlayXp,
  type LocalPlayId,
} from '../../lib/village/local-academy-play'
import type { AcademyContent } from '../../lib/village/village-academy'
import { AcademyPlay } from './AcademyPlay'
import { closeCharacter } from './character-store'
import { openVillagePicker } from './village-actions'
import { localAcademyPlaySkills } from './workshop-progress'

export interface LocalAcademyPlaySheetProps {
  skillId: LocalPlayId
  levels: AcademyContent['levels']
  agent: string
  readerMap: boolean
  side: 'right' | 'bottom'
  margin: number
  zIndex: number
  baseStyle: CSSProperties
  onClose: () => void
  onOpenSkill: (skillId: string, fromMap: boolean) => void
  onShowPlain: () => void
}

export function LocalAcademyPlaySheet({
  skillId,
  levels,
  agent,
  readerMap,
  side,
  margin,
  zIndex,
  baseStyle,
  onClose,
  onOpenSkill,
  onShowPlain,
}: LocalAcademyPlaySheetProps) {
  const playBox = useRef<HTMLDivElement>(null)
  const played = localAcademyPlaySkills.useFlags()
  const playTrainee = useMemo(() => localPlayBrowserTrainee(played, levels), [played, levels])

  useEffect(() => {
    playBox.current?.focus({ preventScroll: true })
  }, [skillId])

  const openNext = (id: string) => onOpenSkill(id, true)
  const next = readerMap ? localPlayNext(skillId, played, agent, openNext) : null
  const paths = readerMap ? localPlayPaths(skillId, played, agent, openNext) : []
  const playedCount = LOCAL_PLAY_IDS.filter(id => played.has(id)).length
  const summonRealAgent = () => {
    onClose()
    closeCharacter()
    openVillagePicker(true)
  }

  return (
    <div
      ref={playBox}
      role="dialog"
      aria-label={ACADEMY_PLAY_TITLES[skillId].title}
      tabIndex={-1}
      data-ui-panel="village-academy"
      data-local-academy-play={skillId}
      className="fixed rounded-xl bg-[#0b0f18] outline-none"
      style={
        side === 'right'
          ? { ...baseStyle, zIndex }
          : { ...baseStyle, height: 'auto', maxHeight: `calc(100dvh - ${margin * 2}px)`, display: 'flex', flexDirection: 'column', zIndex }
      }
    >
      <KitPanel title={ACADEMY_PLAY_TITLES[skillId].title} onClose={onClose} className={side === 'right' ? 'h-full w-full' : 'min-h-0 w-full'}>
        <AcademyPlay
          key={skillId}
          skillId={skillId}
          trainee={playTrainee}
          xp={localPlayXp(skillId)}
          done={played.has(skillId)}
          onDone={() => localAcademyPlaySkills.set(skillId, true)}
          next={next}
          paths={paths}
          gameProgress={{ done: playedCount, total: LOCAL_PLAY_IDS.length }}
          onSummon={summonRealAgent}
        />
        <p data-local-play-note className="mt-2 text-[11.5px] opacity-70">
          Progress stays in this browser and never marks a skill on your agents.
        </p>
        <button type="button" data-academy-plain className="mt-1 min-h-[32px] text-[12.5px] underline" onClick={onShowPlain}>
          See the prompt and checklist
        </button>
      </KitPanel>
    </div>
  )
}
