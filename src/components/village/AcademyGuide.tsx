'use client'

// ░▒▓ ACADEMY GUIDE — whose conversation the Academy checks, and what you do next ▓▒░
// Skills belong to the whole Oasis. The picker on a skill's sheet only says which agent's conversation the
// Academy reads; it lists your own agents too, and picking a new one enrols it. The next-step strip says,
// in one line, where the path goes from here, with a button that opens that skill.

import { useMemo } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { OASIS_TRAINEE, academyNextStep, type AcademySkill, type AcademyTraineeView } from '../../lib/village/village-academy'
import { showNotice } from '../forge/GlobalNotice'
import { academyKeyOf, openAcademyReader, selectAcademyTrainee, setAgentTraining } from './academy-store'
import { agentDisplayName, canTalkTo } from './village-status'

const START = 'start:'

/** Your agents that are not trainees yet: each can be put in training from the picker. */
function useUntrainedAgents(trainees: readonly AcademyTraineeView[]) {
  const agents = useOasisStore(s => s.agentEngine.agents)
  const order = useOasisStore(s => s.agentEngine.order)
  return useMemo(() => {
    const known = new Set(trainees.map(item => item.key))
    return order
      .map(id => agents[id])
      .filter(agent => agent && canTalkTo(agent) && !known.has(academyKeyOf(agent)))
  }, [agents, order, trainees])
}

export function AcademyTraineeSelect({ trainee, trainees: everyone, className }: {
  trainee: AcademyTraineeView | null
  trainees: readonly AcademyTraineeView[]
  className: string
}) {
  // The Oasis's own marks are kept next to the agents'; nobody can read a conversation of those.
  const trainees = useMemo(() => everyone.filter(item => item.key !== OASIS_TRAINEE.key), [everyone])
  const shown = trainee && trainee.key !== OASIS_TRAINEE.key ? trainee : null
  const fresh = useUntrainedAgents(trainees)
  const training = trainees.filter(item => item.training)
  const resting = trainees.filter(item => !item.training)
  // First quests (Battlemage's chain): 'open the Academy and pick the agent you want to build'.
  const picked = () => window.dispatchEvent(new CustomEvent('oasis:quest-signal', { detail: { quest: 'pick-agent' } }))
  const pick = async (value: string) => {
    if (!value.startsWith(START)) {
      selectAcademyTrainee(value || null)
      if (value) picked()
      return
    }
    const agent = useOasisStore.getState().agentEngine.agents[value.slice(START.length)]
    if (!agent) return
    const result = await setAgentTraining({ id: agent.id, name: agentDisplayName(agent), sessionId: agent.sessionId }, true)
    if (result.ok) {
      picked()
      showNotice(`The Academy can read ${agentDisplayName(agent)}'s conversation now.`, 'info', { hint: true })
    } else showNotice(`Could not pick it: ${result.error}`, 'error')
  }
  return (
    <select
      data-academy-trainee=""
      value={shown?.key || ''}
      onChange={event => { void pick(event.target.value) }}
      onKeyDown={event => { if (event.key !== 'Escape') event.stopPropagation() }}
      className={className}
      aria-label="Which agent's conversation the Academy reads"
      title="Which agent's conversation the Academy reads"
    >
      {!shown && <option value="">{fresh.length || trainees.length ? 'pick an agent…' : 'no agents yet'}</option>}
      {training.map(item => <option key={item.key} value={item.key}>{item.name}</option>)}
      {fresh.length > 0 && (
        <optgroup label="Your agents">
          {fresh.map(agent => <option key={agent.id} value={`${START}${agent.id}`}>{agentDisplayName(agent)}</option>)}
        </optgroup>
      )}
      {resting.length > 0 && (
        <optgroup label="Others">
          {resting.map(item => <option key={item.key} value={item.key}>{item.name}</option>)}
        </optgroup>
      )}
    </select>
  )
}

/** What comes next, and the button for it (the banner, and the phone's folded bar). */
export function describeAcademyNextStep({ trainee, skills }: {
  trainee: AcademyTraineeView | null
  skills: readonly AcademySkill[]
}): { kind: ReturnType<typeof academyNextStep>['kind']; text: string; action: { label: string; skillId: string } | null } {
  const step = academyNextStep(trainee, skills)
  if (step.kind === 'pick') return { kind: step.kind, text: 'Open any skill on the map.', action: null }
  if (step.kind === 'do') {
    return {
      kind: step.kind,
      text: step.first
        ? `Start with ${step.skill.name}: open it, copy its text to any of your agents, and see it work.`
        : `Next: ${step.skill.name}, ${step.skill.xp} XP, about ${step.skill.mins} min.`,
      action: { label: step.first ? `Open ${step.skill.name}` : 'Open', skillId: step.skill.id },
    }
  }
  if (step.kind === 'check') {
    return {
      kind: step.kind,
      text: `${step.skill.name}: see it work, then press It works.`,
      action: { label: 'Open', skillId: step.skill.id },
    }
  }
  return {
    kind: step.kind,
    text: 'Your Oasis has every skill on this map.',
    action: null,
  }
}

/** One line: where the path goes from here. `fromMap`: the sheet opens inside the Character menu. */
export function AcademyNextStep({ trainee, skills, fromMap, narrow = false }: {
  trainee: AcademyTraineeView | null
  skills: readonly AcademySkill[]
  fromMap: boolean
  /** In a narrow column: the button stands under the words. */
  narrow?: boolean
}) {
  const { kind, text, action } = describeAcademyNextStep({ trainee, skills })
  const open = (skillId: string) => openAcademyReader(skillId, fromMap)
  return (
    <div data-academy-next={kind} className={`pointer-events-auto flex w-full max-w-[640px] ${narrow ? 'flex-col items-start' : 'items-center'} gap-2 rounded-xl border border-amber-300/30 bg-slate-950/85 px-2.5 py-1.5 text-[11.5px] text-white/90 shadow-[0_10px_30px_rgba(0,0,0,0.4)] sm:w-auto sm:px-3 sm:text-[12px]`}>
      <span className="min-w-0 flex-1">{text}</span>
      {action && (
        <button
          type="button"
          data-academy-next-open={action.skillId}
          onClick={() => open(action.skillId)}
          className="shrink-0 rounded-md border border-amber-300/50 bg-amber-400/20 px-2.5 py-1 text-[11.5px] font-bold text-amber-50 transition hover:bg-amber-400/35"
        >
          {action.label}
        </button>
      )}
    </div>
  )
}
