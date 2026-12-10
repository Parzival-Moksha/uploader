'use client'

// ═══════════════════════════════════════════════════════════════════════════════
// AGENTS TAB — embodiment toggle, walk speed, and timing for agent pipelines
// (conjure dwell, screenshot settle). One stop for everything that shapes how
// NPCs and agent-spawned spells play out.
// ═══════════════════════════════════════════════════════════════════════════════

import { useContext, useSyncExternalStore } from 'react'
import { SettingsContext } from '@/components/scene-lib/contexts'
import { DESK_SCREEN_LIMIT, isDeskScreensMode, type DeskScreensMode } from '@/lib/village/desk-screens'
import { isVillageSoundOn, setVillageSoundOn, subscribeVillageSound } from '@/components/village/village-sound'
import { TAG_SIZE, TAG_STYLES, getTagSettings, getTagSettingsVersion, setTagSettings, subscribeTagSettings } from '@/lib/village/tag-style'
import { TALK_MODES, setTalkMode, useTalkMode } from '@/lib/village/village-talk-setting'
import { KitTabs, KitToggle } from '@/components/ui-kit'
import { VillageWorldRow } from '@/components/village/VillageWorldRow'
import { LEAVE_EFFECTS, getVillageLooks, getVillageLooksVersion, setVillageLooks, subscribeVillageLooks } from '@/lib/village/village-looks'
import { getVillageVoiceMode, subscribeVillageVoice } from '@/components/village/village-companion'
import { VillageVoiceModeTabs } from '@/components/village/VoiceOutSection'
import { isFinishedNearOnly, setFinishedNearOnly, subscribeFinishedNearOnly } from '@/components/village/finished-voice'
import { isComeToMeOn, setComeToMeOn, subscribeComeToMe } from '@/components/village/come-to-me'
import { WakeUpSettings } from './WakeUpSettings'
import { StrictPermissionsSetting } from './StrictPermissionsSetting'
import { MoveSummarySetting } from './MoveSummarySetting'
import { BraveLinkSetting } from './BraveLinkSetting'
import { ClaudePaysSetting } from './ClaudePaysSetting'
import { AccountsSettings } from './AccountsSettings'

/** An on/off row: the kit switch (the design picked in Settings > Experiments > Switches), a title and a line on what it does now. */
function SwitchRow({ on, onToggle, title, hint, data }: { on: boolean; onToggle: () => void; title: string; hint: string; data: string }) {
  return <KitToggle checked={on} onChange={onToggle} label={title} hint={hint} data-setting={data} data-state={on ? 'on' : 'off'} />
}

const DESK_SCREEN_CHOICES: Array<{ mode: DeskScreensMode; label: string; hint: string }> = [
  { mode: 'off', label: 'Off', hint: 'No screen above the desks. E or F next to an agent still opens its panel or screen at once.' },
  { mode: 'nearest', label: 'Nearest', hint: `The ${DESK_SCREEN_LIMIT.nearest} closest agents show their screen.` },
  { mode: 'all', label: 'All', hint: `Every agent near you shows its screen (up to ${DESK_SCREEN_LIMIT.all}). Costs the most per frame.` },
]

export function AgentsTab() {
  const { settings, updateSetting } = useContext(SettingsContext)

  const deskScreens: DeskScreensMode = isDeskScreensMode(settings.villageDeskScreens) ? settings.villageDeskScreens : 'off'
  // Kept in this browser by village-sound.ts / village-companion.ts (they used to be the bell and speaker on the
  // Village bar).
  const chimeOn = useSyncExternalStore(subscribeVillageSound, isVillageSoundOn, () => true)
  const voiceMode = useSyncExternalStore(subscribeVillageVoice, getVillageVoiceMode, () => 'click' as const)
  const finishedNearOnly = useSyncExternalStore(subscribeFinishedNearOnly, isFinishedNearOnly, () => true)
  const comeToMe = useSyncExternalStore(subscribeComeToMe, isComeToMeOn, () => false)
  useSyncExternalStore(subscribeTagSettings, getTagSettingsVersion, () => 0)
  const tagSettings = getTagSettings()
  useSyncExternalStore(subscribeVillageLooks, getVillageLooksVersion, () => 0)
  const looks = getVillageLooks()
  const talkMode = useTalkMode()

  return (
    <div className="space-y-4">
      {/* What agents say to each other, in a thread (village-talk.ts; Anorak, 3 Dec 11:28). */}
      <section>
        <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Threads</div>
        <div className="py-1.5">
          <div className="flex items-center justify-between gap-3 mb-1.5">
            <span className="text-sm text-gray-300">Talk between agents in a thread</span>
            <div className="flex overflow-hidden rounded-md border border-white/15" role="radiogroup" aria-label="Talk between agents in a thread">
              {TALK_MODES.map(choice => (
                <button
                  key={choice.id}
                  type="button"
                  role="radio"
                  aria-checked={talkMode === choice.id}
                  data-thread-talk={choice.id}
                  onClick={() => setTalkMode(choice.id)}
                  className={`px-3 py-1 text-xs font-semibold transition-colors ${talkMode === choice.id ? 'bg-cyan-600 text-white' : 'bg-transparent text-gray-400 hover:bg-white/10 hover:text-white'}`}
                >
                  {choice.label}
                </button>
              ))}
            </div>
          </div>
          <div className="text-[10px] text-gray-500">{TALK_MODES.find(choice => choice.id === talkMode)?.hint}</div>
        </div>
      </section>
      <section>
        <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Name tags</div>
        <div className="py-1.5">
          <div className="flex items-center justify-between gap-3 mb-1.5">
            <span className="text-sm text-gray-300">Style</span>
            <div className="flex overflow-hidden rounded-md border border-white/15" role="radiogroup" aria-label="Name tag style">
              {TAG_STYLES.map(choice => (
                <button
                  key={choice.id}
                  type="button"
                  role="radio"
                  aria-checked={tagSettings.style === choice.id}
                  data-tag-style={choice.id}
                  onClick={() => setTagSettings({ style: choice.id })}
                  className={`px-3 py-1 text-xs font-semibold transition-colors ${tagSettings.style === choice.id ? 'bg-cyan-600 text-white' : 'bg-transparent text-gray-400 hover:bg-white/10 hover:text-white'}`}
                >
                  {choice.label}
                </button>
              ))}
            </div>
          </div>
          <div className="text-[10px] text-gray-500 mb-2">{TAG_STYLES.find(choice => choice.id === tagSettings.style)?.hint}</div>
          <label className="block">
            <span className="flex justify-between text-sm text-gray-300"><span>Size</span><span className="text-gray-500">{Math.round(tagSettings.size * 100)}%</span></span>
            <input
              type="range"
              data-tag-size
              min={TAG_SIZE.min * 100}
              max={TAG_SIZE.max * 100}
              step={5}
              value={Math.round(tagSettings.size * 100)}
              onChange={event => setTagSettings({ size: Number(event.target.value) / 100 })}
              className="w-full accent-cyan-400"
            />
          </label>
          <div className="text-[10px] text-gray-500">The name always turns to you; the marker (! or ?) stands upright and turns slowly. The colour is the agent's own, set in its settings menu.</div>
        </div>
        <SwitchRow
          data="village-keys-bottom"
          on={tagSettings.keysAtBottom}
          onToggle={() => setTagSettings({ keysAtBottom: !tagSettings.keysAtBottom })}
          title="T / E / F also at the bottom of the screen"
          hint={tagSettings.keysAtBottom ? 'The banner shows too, under the keys over the agent you are near.' : 'Off: the keys show over the agent you are near, in the world.'}
        />
        <div>
        </div>
      </section>
      <section>
        <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Agents in the village</div>
        {/* The shared UI kit (components/ui-kit): its look follows Settings' style switch. */}
        <VillageWorldRow />
        <div className="flex flex-col gap-2 py-1" data-village-looks>
          <KitToggle
            checked={looks.desks}
            onChange={desks => setVillageLooks({ desks })}
            label="Desks"
            hint={looks.desks ? 'Each agent on the ring has its desk.' : 'No desks: the agents stand in the ring; their screens and markers stay.'}
          />
          <div>
            <div className="mb-1 text-sm text-gray-300">When an agent leaves</div>
            <KitTabs tabs={LEAVE_EFFECTS.map(choice => ({ id: choice.id, label: choice.label, title: choice.hint }))} active={looks.leave} onChange={leave => setVillageLooks({ leave })} />
            <div className="kit-hint mt-1">{LEAVE_EFFECTS.find(choice => choice.id === looks.leave)?.hint} Dismiss an agent (its panel, or Delete) to see it.</div>
          </div>
          <KitToggle
            checked={looks.leaveSound}
            onChange={leaveSound => setVillageLooks({ leaveSound })}
            label="Sound when an agent leaves"
            hint={looks.leaveSound ? 'A rising whine for the spin, a click and hum for the CRT, a poof (made on the spot, no files).' : 'Silent.'}
          />
        </div>
      </section>
      <section>
        <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Village</div>
        <div className="py-1.5">
          <div className="flex items-center justify-between gap-3 mb-1.5">
            <span className="text-sm text-gray-300">Desk screens</span>
            <div className="flex overflow-hidden rounded-md border border-white/15" role="radiogroup" aria-label="Desk screens">
              {DESK_SCREEN_CHOICES.map(choice => (
                <button
                  key={choice.mode}
                  type="button"
                  role="radio"
                  aria-checked={deskScreens === choice.mode}
                  data-desk-screens={choice.mode}
                  onClick={() => updateSetting('villageDeskScreens', choice.mode)}
                  className={`px-3 py-1 text-xs font-semibold transition-colors ${deskScreens === choice.mode ? 'bg-cyan-600 text-white' : 'bg-transparent text-gray-400 hover:bg-white/10 hover:text-white'}`}
                >
                  {choice.label}
                </button>
              ))}
            </div>
          </div>
          <div className="text-[10px] text-gray-500">
            {DESK_SCREEN_CHOICES.find(choice => choice.mode === deskScreens)?.hint} Name labels and status signs always show.
          </div>
        </div>
        <SwitchRow
          data="village-chime"
          on={chimeOn}
          onToggle={() => setVillageSoundOn(!chimeOn)}
          title="Chime when an agent needs you"
          hint={chimeOn ? 'A chime plays when an agent is stopped on you: a permission or question card, or an error. Not for missions, not when it just finished.' : 'Silent: the ! and ? over their heads still show it.'}
        />
        <div className="py-1.5" data-setting="village-voices">
          <div className="text-sm text-gray-300 mb-1.5">Agent voices</div>
          <VillageVoiceModeTabs />
        </div>
        <SwitchRow
          data="village-come-to-me"
          on={comeToMe}
          onToggle={() => setComeToMeOn(!comeToMe)}
          title="Agents come to me when they're stuck"
          hint={comeToMe ? 'An agent stopped on a permission or question card, or on an error, walks up to you (unless its own Come to me is off). Missions and finished reports never do.' : 'Off: they stay where they are; the ? or ! over their heads shows it. Follow me (Anorak) is separate.'}
        />
        {voiceMode === 'auto' && (
          <SwitchRow
            data="village-finished-near"
            on={finishedNearOnly}
            onToggle={() => setFinishedNearOnly(!finishedNearOnly)}
            title="Auto: quiet when I open an agent from afar"
            hint={finishedNearOnly ? 'On: a finished report is said when you open the agent standing next to it (or with it selected). Opened from far away (the Agents menu, N), it stays quiet and you can press Play. One that needs you speaks wherever you open it.' : 'Off: every agent says its line when you open it, from anywhere.'}
          />
        )}
        <KitToggle
          checked={settings.villageAcademy !== false}
          onChange={() => updateSetting('villageAcademy', settings.villageAcademy === false)}
          label="Academy"
          hint={settings.villageAcademy !== false ? 'The skill map opens with K, and agents in training are stone until they have Spirit and Body.' : 'No skill map and no stone agents. Progress is kept.'}
          data-village-academy={settings.villageAcademy !== false ? 'on' : 'off'}
        />
        {settings.villageAcademy !== false && (
          <KitToggle
            checked={settings.villageAcademyTree === true}
            onChange={() => updateSetting('villageAcademyTree', settings.villageAcademyTree !== true)}
            label="Skill tree in the world"
            hint={settings.villageAcademyTree === true ? 'The tree also stands behind the spawn point, as a stair of terraces.' : 'Off: the skill map (K) is the way in.'}
            data-village-academy-tree={settings.villageAcademyTree === true ? 'on' : 'off'}
          />
        )}
        <KitToggle
          checked={settings.villageFilmMode === true}
          onChange={() => updateSetting('villageFilmMode', settings.villageFilmMode !== true)}
          label="Film mode"
          hint={settings.villageFilmMode === true
            ? 'On for recording: no T / E / F keys float over the agents. Turn it off when the take is done. The skill tree has its own switch above.'
            : 'For recording: hides the T / E / F keys over the agents. The skill tree has its own switch above.'}
          data-village-film-mode={settings.villageFilmMode === true ? 'on' : 'off'}
        />
      </section>

      <section className="border-t border-white/10 pt-3">
        <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Agent Embodiment</div>

        <KitToggle
          checked={settings.agentIdleVariety !== false}
          onChange={() => updateSetting('agentIdleVariety', settings.agentIdleVariety === false)}
          label="Idle variety"
          hint={settings.agentIdleVariety !== false ? 'Waiting for you: torch, spell, folded arms, sword, swim. Working: phone, fixing, chopping. Each agent takes turns in its own order.' : 'One pose each: folded arms while waiting for you, the phone while working.'}
          data-agent-idle-variety={settings.agentIdleVariety !== false ? 'on' : 'off'}
        />

        <KitToggle
          checked={settings.agentActionMode === 'embodied'}
          onChange={() => updateSetting('agentActionMode', settings.agentActionMode === 'embodied' ? 'instant' : 'embodied')}
          label="Embodied Agent Actions"
          hint={settings.agentActionMode === 'embodied' ? 'Agents walk, cast, and settle before manifestations visibly land.' : 'Agent world changes apply immediately without slow-mo staging.'}
          data-agent-action-mode={settings.agentActionMode === 'embodied' ? 'embodied' : 'instant'}
        />

        <div className="py-1.5">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-sm text-gray-300">Agent Walk Speed</span>
            <span className="text-xs text-cyan-300 font-mono">{settings.agentWalkSpeed.toFixed(1)} m/s</span>
          </div>
          <input
            type="range"
            min={0.5} max={12} step={0.5}
            value={settings.agentWalkSpeed}
            onChange={e => updateSetting('agentWalkSpeed', parseFloat(e.target.value))}
            className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-cyan-500"
          />
        </div>
      </section>

      <section className="border-t border-white/10 pt-3">
        <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-0.5 font-mono">Agent Timing</div>
        <div className="text-[10px] text-gray-500 mb-2">
          How long agents pause for conjure VFX and pre-screenshot settling. Tune up for cinematic playback, down for headless speed.
        </div>

        <div className="py-1.5">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-sm text-gray-300">Conjure Duration</span>
            <span className="text-xs text-cyan-300 font-mono">{(settings.agentConjureDurationMs / 1000).toFixed(1)}s</span>
          </div>
          <input
            type="range"
            min={0} max={12000} step={250}
            value={settings.agentConjureDurationMs}
            onChange={e => updateSetting('agentConjureDurationMs', parseInt(e.target.value))}
            className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-cyan-500"
          />
        </div>

        <div className="py-1.5">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-sm text-gray-300">Screenshot Settle</span>
            <span className="text-xs text-cyan-300 font-mono">{settings.agentScreenshotSettleMs} ms</span>
          </div>
          <input
            type="range"
            min={0} max={2000} step={20}
            value={settings.agentScreenshotSettleMs}
            onChange={e => updateSetting('agentScreenshotSettleMs', parseInt(e.target.value))}
            className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-cyan-500"
          />
        </div>
      </section>
      {/* Quiet hours and the daily cap of agents' scheduled wake-ups (the engine keeps them). */}
      <WakeUpSettings />
      {/* The Claude accounts the agents run on, and the village's default (the engine keeps them). */}
      <AccountsSettings />
      {/* Strict permissions: off by default (the Oasis trusts its agents); on, widenings take the owner's yes. */}
      <StrictPermissionsSetting />
      <MoveSummarySetting />
      <ClaudePaysSetting />
      <BraveLinkSetting />
      {/* The engine and page server's lights and Restart buttons moved to Settings > Misc (ServicesSettings). */}
    </div>
  )
}
