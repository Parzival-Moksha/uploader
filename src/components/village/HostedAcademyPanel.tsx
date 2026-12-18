'use client'

import { useMemo, useState } from 'react'
import catalog from '@/lib/village/academy-public-catalog.json'
import { KitButton, KitCard, KitTextField, KitSelectField } from '../ui-kit'
import { workshopSkills } from './workshop-progress'

/** Hosted visitors explore the complete teaching catalog without contacting a local Prof or agent. */
export function HostedAcademyPanel() {
  const checked = workshopSkills.useFlags()
  const [selected, setSelected] = useState(catalog.skills[0].id)
  const [query, setQuery] = useState('')
  const [lane, setLane] = useState('all')
  const [copied, setCopied] = useState<string | null>(null)
  const [copyError, setCopyError] = useState<string | null>(null)
  const shown = useMemo(() => catalog.skills.filter(skill => (lane === 'all' || skill.lane === lane) && `${skill.name} ${skill.what}`.toLowerCase().includes(query.toLowerCase())), [query, lane])
  const skill = catalog.skills.find(item => item.id === selected) || catalog.skills[0]
  const pick = (id: string) => { setSelected(id); setCopied(null); setCopyError(null) }
  const copy = async () => {
    try { await navigator.clipboard.writeText(skill.prompt); setCopied(skill.id); setCopyError(null) }
    catch { setCopyError(skill.id) }
  }
  return <div data-workshop="skills" className="flex h-full min-h-0 flex-col gap-3 p-3">
    <div className="shrink-0">
      <h2 className="text-xl font-bold">Build your AI co-founder</h2>
      <p className="text-sm opacity-75">Explore all {catalog.skills.length} skills. Copy a prompt into your own AI, then tick what you have tried.</p>
      <p className="text-xs opacity-60">Your checklist stays in this browser. Ticks are your own notes, not a checked qualification.</p>
    </div>
    <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row">
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <KitTextField data-voice-mic="off" aria-label="Find a skill" placeholder="Find a skill" value={query} onChange={event => setQuery(event.target.value)} className="w-full" />
        <KitSelectField aria-label="Skill path" value={lane} onChange={event => setLane(event.target.value)} className="w-full">
          <option value="all">All paths · {checked.size} tried</option>
          {catalog.lanes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </KitSelectField>
        <div data-workshop="skill-tree" className="min-h-0 flex-1 overflow-y-auto pr-1">
          {catalog.lanes.filter(item => lane === 'all' || item.id === lane).map(item => {
            const skills = shown.filter(skill => skill.lane === item.id)
            if (!skills.length) return null
            return <section key={item.id} className="mb-4">
              <h3 className="mb-2 border-b border-white/20 pb-1 text-sm font-bold uppercase tracking-wider">{item.name}</h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {skills.map(item => <button key={item.id} type="button" data-workshop-skill={item.id} aria-pressed={selected === item.id} onClick={() => pick(item.id)} className={`rounded-lg border p-3 text-left ${selected === item.id ? 'border-amber-300 bg-amber-400/15' : 'border-white/20 bg-black/20 hover:bg-white/10'}`}>
                  <span className="block font-bold">{checked.has(item.id) ? '✓ ' : ''}{item.name}</span>
                  <span className="block text-xs opacity-60">Step {item.tier + 1}{item.needs.length ? ' · after ' + item.needs.map(id => catalog.skills.find(parent => parent.id === id)?.name || id).join(', ') : ' · start here'}</span>
                </button>)}
              </div>
            </section>
          })}
          {!shown.length && <p className="p-3 text-sm">No matching skills.</p>}
        </div>
      </div>
      <KitCard data-workshop="skill-detail" className="max-h-[55vh] min-h-0 flex-1 overflow-y-auto md:max-h-none">
        <h3 className="mb-2 text-xl font-bold">{skill.name}</h3>
        <p className="mb-4 text-sm leading-relaxed">{skill.what}</p>
        <div className="mb-2 flex items-center justify-between gap-2"><h4 className="font-bold">Try this in your AI</h4><KitButton data-workshop-copy onClick={() => { void copy() }}>{copied === skill.id ? 'Copied ✓' : 'Copy prompt'}</KitButton></div>
        <div tabIndex={0} data-workshop="prompt" className="mb-3 select-text whitespace-pre-wrap rounded border border-white/20 bg-black/30 p-3 text-sm leading-relaxed">{skill.prompt}</div>
        {copyError === skill.id && <p role="status" className="mb-3 text-sm">Select the prompt above and copy it with your keyboard.</p>}
        <h4 className="mb-1 font-bold">See if it works</h4><p className="mb-4 text-sm">{skill.proof}</p>
        {skill.needs.length > 0 && <div className="mb-4"><h4 className="mb-1 text-sm font-bold">Earlier steps</h4>{skill.needs.map(id => <button key={id} type="button" onClick={() => pick(id)} className="mr-2 underline">{catalog.skills.find(parent => parent.id === id)?.name || id}</button>)}</div>}
        <label className="flex cursor-pointer items-center gap-2 rounded border border-white/20 p-3"><input type="checkbox" checked={checked.has(skill.id)} onChange={event => workshopSkills.set(skill.id, event.target.checked)} /><span>I tried this skill</span></label>
      </KitCard>
    </div>
  </div>
}
