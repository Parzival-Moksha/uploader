'use client'

// ═══════════════════════════════════════════════════════════════════════════════
// AGENTS TAB — decluttered, theme-native Settings > Agents using the shared Oasis
// UI kit across Glass, Forged, Parchment, and Rune on desktop and phone.
// ═══════════════════════════════════════════════════════════════════════════════

import { useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { SettingsContext } from '@/components/scene-lib/contexts'
import { DESK_SCREEN_LIMIT, isDeskScreensMode, type DeskScreensMode } from '@/lib/village/desk-screens'
import { isVillageSoundOn, setVillageSoundOn, subscribeVillageSound } from '@/components/village/village-sound'
import { TAG_SIZE, TAG_STYLES, getTagSettings, getTagSettingsVersion, setTagSettings, subscribeTagSettings, type TagStyle } from '@/lib/village/tag-style'
import { TALK_MODES, setTalkMode, useTalkMode } from '@/lib/village/village-talk-setting'
import type { TalkMode } from '@/lib/village/village-talk'
import { KitCard, KitChip, KitSlider, KitTabs, KitToggle, useKitStyle } from '@/components/ui-kit'
import { VillageWorldRow } from '@/components/village/VillageWorldRow'
import { getVillageVoiceMode, subscribeVillageVoice } from '@/components/village/village-companion'
import { VillageVoiceModeTabs } from '@/components/village/VoiceOutSection'
import { isFinishedNearOnly, setFinishedNearOnly, subscribeFinishedNearOnly } from '@/components/village/finished-voice'
import { isComeToMeOn, setComeToMeOn, subscribeComeToMe } from '@/components/village/come-to-me'
import { getAgentEngineClient } from '@/lib/agent-engine-client'
import { WakeUpSettings } from './WakeUpSettings'
import { PlansAndFailoverSection } from './PlansAndFailoverSection'
import { StrictPermissionsSetting } from './StrictPermissionsSetting'
import { BraveLinkSetting } from './BraveLinkSetting'

/** An on/off row using the shared kit toggle. */
function SwitchRow({ on, onToggle, title, hint, data }: { on: boolean; onToggle: () => void; title: string; hint: string; data: string }) {
  return <KitToggle checked={on} onChange={onToggle} label={title} hint={hint} data-setting={data} data-state={on ? 'on' : 'off'} />
}

const DESK_SCREEN_CHOICES: Array<{ id: DeskScreensMode; label: string; hint: string }> = [
  { id: 'off', label: 'Off', hint: 'No floating screens above stations. E or F next to an agent still opens its panel or screen at once.' },
  { id: 'nearest', label: 'Nearest', hint: `The ${DESK_SCREEN_LIMIT.nearest} closest agents show their screen.` },
  { id: 'all', label: 'All', hint: `Every agent near you shows its screen (up to ${DESK_SCREEN_LIMIT.all}). Costs the most per frame.` },
]

export interface AgentsTabProps {
  /** Optional extension slot for Harness Parity Repair 3 inside Plans & Failover. */
  failoverSlot?: ReactNode
}

export function AgentsTab({ failoverSlot }: AgentsTabProps = {}) {
  const { settings, updateSetting } = useContext(SettingsContext)
  const kit = useKitStyle()

  const deskScreens: DeskScreensMode = isDeskScreensMode(settings.villageDeskScreens) ? settings.villageDeskScreens : 'off'
  const chimeOn = useSyncExternalStore(subscribeVillageSound, isVillageSoundOn, () => true)
  const voiceMode = useSyncExternalStore(subscribeVillageVoice, getVillageVoiceMode, () => 'click' as const)
  const finishedNearOnly = useSyncExternalStore(subscribeFinishedNearOnly, isFinishedNearOnly, () => true)
  const comeToMe = useSyncExternalStore(subscribeComeToMe, isComeToMeOn, () => false)
  useSyncExternalStore(subscribeTagSettings, getTagSettingsVersion, () => 0)
  const tagSettings = getTagSettings()
  const talkMode = useTalkMode()

  // Advanced / Security stays tucked & collapsed by default; still checks Brave link alert so a restored link never hides silently.
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [braveRestored, setBraveRestored] = useState(false)
  useEffect(() => {
    getAgentEngineClient().cmd('braveLink', {})
      .then(reply => {
        const data = (reply as { data?: { on?: boolean; restored?: boolean } })?.data
        setBraveRestored(Boolean(data && !data.on && data.restored))
      })
      .catch(() => {})
  }, [])

  const warnClass = kit === 'parchment' ? 'text-[#8b2500] font-semibold' : 'text-amber-300'

  return (
    <div className="space-y-4">
      {/* What agents say to each other in a thread */}
      <section className="space-y-1.5">
        <div className="kit-label">Threads</div>
        <div className="text-[13px] font-medium">Talk between agents in a thread</div>
        <div data-thread-talk={talkMode}>
          <KitTabs<TalkMode>
            tabs={TALK_MODES.map(choice => ({ id: choice.id, label: choice.label, title: choice.hint }))}
            active={talkMode}
            onChange={setTalkMode}
          />
        </div>
        <div className="kit-hint">{TALK_MODES.find(choice => choice.id === talkMode)?.hint}</div>
      </section>

      {/* Name tags */}
      <section className="space-y-2.5">
        <div className="kit-label">Name tags</div>
        <div className="space-y-1.5">
          <div className="text-[13px] font-medium">Style</div>
          <div data-tag-style={tagSettings.style}>
            <KitTabs<TagStyle>
              tabs={TAG_STYLES.map(choice => ({ id: choice.id, label: choice.label, title: choice.hint }))}
              active={tagSettings.style}
              onChange={style => setTagSettings({ style })}
            />
          </div>
          <div className="kit-hint">{TAG_STYLES.find(choice => choice.id === tagSettings.style)?.hint}</div>
        </div>
        <div data-tag-size={Math.round(tagSettings.size * 100)}>
          <KitSlider
            label="Size"
            min={TAG_SIZE.min * 100}
            max={TAG_SIZE.max * 100}
            step={5}
            value={Math.round(tagSettings.size * 100)}
            onChange={pct => setTagSettings({ size: pct / 100 })}
            format={pct => `${pct}%`}
            hint="The name turns to you; the marker (! or ?) stands upright. Each agent's colour is set in its own panel."
          />
        </div>
      </section>

      {/* Online companions default (unifies world follow rules) */}
      <section className="space-y-1.5">
        <div className="kit-label">Online companions default</div>
        <VillageWorldRow />
      </section>

      {/* Village */}
      <section className="space-y-2">
        <div className="kit-label">Village</div>
        <div className="space-y-1.5">
          <div className="text-[13px] font-medium">Desk screens</div>
          <div data-desk-screens={deskScreens}>
            <KitTabs<DeskScreensMode>
              tabs={DESK_SCREEN_CHOICES.map(choice => ({ id: choice.id, label: choice.label, title: choice.hint }))}
              active={deskScreens}
              onChange={mode => updateSetting('villageDeskScreens', mode)}
            />
          </div>
          <div className="kit-hint">
            {DESK_SCREEN_CHOICES.find(choice => choice.id === deskScreens)?.hint} Name labels and status signs always show.
          </div>
        </div>
        <SwitchRow
          data="village-chime"
          on={chimeOn}
          onToggle={() => setVillageSoundOn(!chimeOn)}
          title="Chime when an agent needs you"
          hint={chimeOn ? 'Plays a chime when an agent stops on a permission card, question, or error.' : 'Silent: the ! and ? over their heads still show it.'}
        />
        <div className="space-y-1.5" data-setting="village-voices">
          <div className="text-[13px] font-medium">Agent voices</div>
          <VillageVoiceModeTabs />
        </div>
        <SwitchRow
          data="village-come-to-me"
          on={comeToMe}
          onToggle={() => setComeToMeOn(!comeToMe)}
          title="Agents come to me when they're stuck"
          hint={comeToMe ? 'An agent stopped on a permission card, question, or error walks up to you (unless its own Come to me is off).' : 'Off: they stay at their place; the ? or ! over their heads shows it.'}
        />
        {voiceMode === 'auto' && (
          <SwitchRow
            data="village-finished-near"
            on={finishedNearOnly}
            onToggle={() => setFinishedNearOnly(!finishedNearOnly)}
            title="Auto: quiet when I open an agent from afar"
            hint={finishedNearOnly ? 'On: finished reports play when you open the agent next to it; opened from the Agents menu (N), it waits for Play.' : 'Off: every agent speaks when you open it, from anywhere.'}
          />
        )}
        <KitToggle
          checked={settings.villageAcademy !== false}
          onChange={() => updateSetting('villageAcademy', settings.villageAcademy === false)}
          label="Academy"
          hint={settings.villageAcademy !== false ? 'The skill map opens with K, and trainees are stone until they have Spirit and Body.' : 'No skill map and no stone agents. Progress is kept.'}
          data-village-academy={settings.villageAcademy !== false ? 'on' : 'off'}
        />
      </section>

      {/* Agent Embodiment */}
      <section className="space-y-2">
        <div className="kit-label">Agent Embodiment</div>
        <KitToggle
          checked={settings.agentIdleVariety !== false}
          onChange={() => updateSetting('agentIdleVariety', settings.agentIdleVariety === false)}
          label="Idle variety"
          hint={settings.agentIdleVariety !== false ? 'Waiting: torch, spell, folded arms, sword, swim. Working: phone, fixing, chopping.' : 'One pose each: folded arms while waiting, phone while working.'}
          data-agent-idle-variety={settings.agentIdleVariety !== false ? 'on' : 'off'}
        />
        <KitToggle
          checked={settings.agentActionMode === 'embodied'}
          onChange={() => updateSetting('agentActionMode', settings.agentActionMode === 'embodied' ? 'instant' : 'embodied')}
          label="Embodied Agent Actions"
          hint={settings.agentActionMode === 'embodied' ? 'Agents walk, cast, and settle before manifestations visibly land.' : 'Agent world changes apply immediately without staging.'}
          data-agent-action-mode={settings.agentActionMode === 'embodied' ? 'embodied' : 'instant'}
        />
        <div data-agent-walk-speed={settings.agentWalkSpeed.toFixed(1)}>
          <KitSlider
            label="Agent walk speed"
            min={0.5}
            max={12}
            step={0.5}
            value={settings.agentWalkSpeed}
            onChange={v => updateSetting('agentWalkSpeed', v)}
            format={v => `${v.toFixed(1)} m/s`}
          />
        </div>
      </section>

      {/* Scheduled wake-ups */}
      <WakeUpSettings />

      {/* Unified Plans & Failover (Claude accounts + billing mode + Repair 3 failover hook) */}
      <PlansAndFailoverSection failoverSlot={failoverSlot} />

      {/* Advanced / Security — tucked & collapsed by default */}
      <section data-advanced-security className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="kit-label">Advanced / Security</span>
            {braveRestored && !advancedOpen && (
              <span className={`text-[10.5px] ${warnClass}`} data-advanced-security-alert>
                Brave link restored
              </span>
            )}
          </div>
          <KitChip
            aria-expanded={advancedOpen}
            data-advanced-security-toggle
            onClick={() => setAdvancedOpen(open => !open)}
          >
            {advancedOpen ? 'Hide' : 'Show'}
          </KitChip>
        </div>
        {!advancedOpen && (
          <div className="kit-hint">
            Strict permissions and Brave browser wallet isolation.
          </div>
        )}
        {advancedOpen && (
          <KitCard className="space-y-3" data-advanced-security-body>
            <StrictPermissionsSetting embedded />
            <BraveLinkSetting embedded onRestoredChange={setBraveRestored} />
          </KitCard>
        )}
      </section>
    </div>
  )
}
