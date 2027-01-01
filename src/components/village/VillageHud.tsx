'use client'

// ░▒▓ VILLAGE HUD — the Agents menu (VillageAgentsMenu), the Academy reader, the "T talk" / "E summon" prompts ▓▒░
// The Village bar that sat at the top is gone (the owner, 2026-11-17: "ugly and useless"): the chime and voice
// switches are in Settings → Agents, Skills is a main-menu tile (and K), and Summon is in Agents, the spellbook
// and placed circles (E). An offline engine is the red ConnectionWarning (forge/ConnectionWarning.tsx).

import { type ControlId } from '@/lib/controls/keybindings'
import { useControlKey } from '@/lib/controls/use-keybindings'
import { useSyncExternalStore, type ReactNode } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { isGoogleFormWorldObjects } from '../../lib/spatial-web'
import { isInVillagePlaza, subscribeVillagePlaza } from './village-actions'
import { VillageAgentsMenu } from './VillageAgentsMenu'
import { AccountsWatch } from './AccountsWatch'
import { NetworkWatch } from './NetworkWatch'
import { VillageWatch } from './VillageWatch'
import { StudioConversation } from './ConversationButton'
import { VillageAcademyReader } from './VillageAcademyReader'
import { GAME_HUD_TEXT, GameKeycap } from '../forge/GameKeycap'

/** Bottom-centre game prompt: a chamfered banner, a title, and key prompts in a row. */
export function PromptBanner({ accent, title, children }: { accent: string; title: string; children: ReactNode }) {
  return (
    <div className="pointer-events-none fixed bottom-[104px] left-1/2 z-[calc(var(--z-hud)_+_10)] -translate-x-1/2 max-[700px]:bottom-28" style={{ filter: `drop-shadow(0 8px 18px rgba(0,0,0,0.55)) drop-shadow(0 0 14px ${accent}33)` }}>
      <div
        className="relative px-7 pb-2.5 pt-1.5"
        style={{
          clipPath: 'polygon(16px 0, calc(100% - 16px) 0, 100% 50%, calc(100% - 16px) 100%, 16px 100%, 0 50%)',
          background: `linear-gradient(180deg, rgba(2,6,23,0.9), rgba(15,23,42,0.78) 60%, ${accent}22)`,
        }}
      >
        <span className="absolute inset-x-6 top-0 h-px" style={{ background: `linear-gradient(90deg, transparent, ${accent}, transparent)` }} />
        <span className="absolute inset-x-10 bottom-0 h-px" style={{ background: `linear-gradient(90deg, transparent, ${accent}88, transparent)` }} />
        <div className="mb-1.5 max-w-[320px] truncate text-center text-[10px]" style={{ ...GAME_HUD_TEXT, color: accent, letterSpacing: '0.26em' }}>{title}</div>
        <div className="flex items-center justify-center gap-5">{children}</div>
      </div>
    </div>
  )
}

/** A key prompt: `control` names the action, and the keycap shows its key as Settings > Controls has it now. */
export function KeyPrompt({ k, control, label, accent, primary = false, className = '' }: { k?: string; control?: ControlId; label: string; accent: string; primary?: boolean; className?: string }) {
  const bound = useControlKey(control ?? 'use')
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <GameKeycap size="md" accent={accent} pulse={primary}>{control ? bound : k}</GameKeycap>
      <span className={primary ? 'text-[13px]' : 'text-[11.5px]'} style={{ ...GAME_HUD_TEXT, opacity: primary ? 1 : 0.88 }}>{label}</span>
    </span>
  )
}

export function VillageHud() {
  const focusedId = useOasisStore(s => s.agentEngine.focusedAgentId)
  const nearbyId = useOasisStore(s => s.agentEngine.nearbyAgentId)
  const isFormWorld = useOasisStore(s => isGoogleFormWorldObjects(s.spatialWebObjects))
  const inPlaza = useSyncExternalStore(subscribeVillagePlaza, isInVillagePlaza, () => false)

  return (
    <>
      {/* The roster lives in the Agents menu on the left: hidden in Google Form worlds so forms stay bare. */}
      {!isFormWorld && <VillageAgentsMenu />}
      {/* A notice when a Claude account runs out or comes back (engine accounts.js). */}
      <AccountsWatch />
      {/* "Offline since 19:26", large, while this PC has no internet (engine network.js). */}
      <NetworkWatch />
      {/* A video to watch: the watched mark and the Later card. A page card: it lived inside the 3D scene until
          3 Dec, where its <div>/<span>/<button> crashed the renderer ("R3F: Span is not part of the THREE namespace"). */}
      <VillageWatch />
      <StudioConversation />
      {/* The Academy: the prompt at a node of the skill tree, and the node's sheet. */}
      <VillageAcademyReader />

      {inPlaza && !nearbyId && !focusedId && (
        <PromptBanner accent="#fbbf24" title="Summoning circle">
          <KeyPrompt control="use" label="Summon an agent" accent="#fbbf24" primary />
        </PromptBanner>
      )}
    </>
  )
}
