'use client'

// ░▒▓ SKILL PARTS — the two halves of every skill's sheet, for the local Academy and the demo ▓▒░
// The owner, 1 Jan: "for each skill, I kind of want that to be different like, how to build it and how to test it."
// Part 1: what you give your agent (the keys that open it, and the prompt). Part 2: what you should see when it works,
// and a way to try it. Presentational: no store, no fetch. The parent hands in what is held and what a press does.

import { useEffect, useState, type ReactNode } from 'react'
import { KitButton, KitCard, KitChip } from '../ui-kit'
import { ACADEMY_HARNESSES, ACADEMY_KEY_COLOR, BROWSER_DRIVER_KEYS, type AcademyContent, type AcademySkill } from '../../lib/village/village-academy'
import { KEY_KIND_WORD, type KeyState } from '../../lib/village/keychain'
import { OPEN_ICONS } from './keychain-layout'

const LABEL = 'mb-1 text-[12.5px] font-bold opacity-80'

export function SkillLabel({ children }: { children: ReactNode }) {
  return <div className={LABEL}>{children}</div>
}

const PILL = 'inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-[13px]'
const pillLook = (have: boolean) => ({ borderColor: have ? '#2f9e6b' : 'color-mix(in srgb, currentColor 28%, transparent)', background: have ? 'rgba(47,158,107,0.24)' : 'transparent' })

/** A plain mark drawn in the text's colour, or a small picture. */
function Mark({ src, size = 16 }: { src: string; size?: number }) {
  if (!src.endsWith('.svg')) return <img src={src} alt="" width={size + 4} height={size + 4} loading="lazy" decoding="async" draggable={false} className="shrink-0 rounded object-cover" style={{ width: size + 4, height: size + 4 }} />
  const mask = `url(${src}) center / contain no-repeat`
  return <span aria-hidden data-mark={src} className="shrink-0" style={{ width: size, height: size, background: 'currentColor', WebkitMask: mask, mask }} />
}

/** Body: the harnesses there are, with their marks, and which of them are on this computer. */
function Harnesses({ installed }: { installed?: readonly string[] }) {
  return (
    <div data-skill-harnesses className="mb-3">
      <SkillLabel>Any one of these is a body</SkillLabel>
      <div className="flex flex-wrap gap-1.5">
        {ACADEMY_HARNESSES.map(({ id, name, icon, link }) => {
          const have = Boolean(installed?.includes(id))
          return (
            <span key={id} data-harness={id} data-harness-state={have ? 'have' : 'missing'} className={PILL} style={pillLook(have)}>
              <Mark src={icon} />
              <span className="font-bold">{name}</span>
              {have ? <span className="font-bold">✓ <span className="sr-only">installed here</span></span>
                : <a href={link} target="_blank" rel="noopener noreferrer" className="shrink-0 underline opacity-80 hover:opacity-100">get it ↗</a>}
            </span>
          )
        })}
      </div>
    </div>
  )
}

function KeyPill({ id, content, state }: { id: string; content: AcademyContent; state: KeyState }) {
  const key = content.keys.find(item => item.id === id) || { id, name: id, kind: 'account' as const, cost: '', link: '', note: '' }
  const color = ACADEMY_KEY_COLOR[key.kind]
  const have = state === 'have'
  return (
    <span
      data-academy-key={id}
      data-key-state={state}
      title={[KEY_KIND_WORD[key.kind], key.cost, key.note].filter(Boolean).join(' · ')}
      className={PILL}
      style={pillLook(have)}
    >
      {OPEN_ICONS.has(id) && id !== 'pi' ? <Mark src={`/ui/keys-open/${id}.svg`} /> : <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ border: `1.5px solid color-mix(in srgb, ${color} 65%, currentColor)`, background: have ? color : 'transparent' }} />}
      <span className="font-bold">{key.name}</span>
      {have ? <span className="font-bold">✓ <span className="sr-only">you have it</span></span>
        : key.link ? <a href={key.link} target="_blank" rel="noopener noreferrer" className="shrink-0 underline opacity-80 hover:opacity-100">get it ↗</a> : null}
    </span>
  )
}

/** The keys that open it: any one of the list, or a whole combo. */
function SkillKeys({ skill, content, keyState, onOpenKeychain }: { skill: AcademySkill; content: AcademyContent; keyState: (id: string) => KeyState; onOpenKeychain: (focus: string | null) => void }) {
  const combos = skill.combos || []
  if (!skill.keys.length && !combos.length) return null
  const drivers = skill.keys.length > 0 && skill.keys.every(id => BROWSER_DRIVER_KEYS.includes(id))
  const pills = (ids: readonly string[]) => ids.map(id => <KeyPill key={id} id={id} content={content} state={keyState(id)} />)
  return (
    <div data-skill-keys className="mb-3">
      <SkillLabel>
        {skill.id === 'voicein' ? 'Works without a key. Or use one of these'
          : drivers ? 'It needs a browser driver. Any one of these' : skill.keys.length > 1 ? 'Any one of these opens it' : 'This opens it'}
      </SkillLabel>
      <div className="flex flex-wrap gap-1.5">{pills(skill.keys)}</div>
      {combos.map(combo => (
        <div key={combo.name} data-skill-combo={combo.name} className="mt-2">
          <SkillLabel>{`Or ${combo.name}, which takes ${combo.all.length === 2 ? 'both' : 'all'} of these`}</SkillLabel>
          <div className="flex flex-wrap items-center gap-1.5">
            {combo.all.map((group, index) => (
              <span key={group.join('|')} className="flex flex-wrap items-center gap-1.5">
                {index > 0 && <span className="font-bold opacity-70">+</span>}
                {group.map((id, place) => (
                  <span key={id} className="inline-flex items-center gap-1.5">{place > 0 && <span className="opacity-60">or</span>}<KeyPill id={id} content={content} state={keyState(id)} /></span>
                ))}
              </span>
            ))}
          </div>
        </div>
      ))}
      {skill.way && <div className="mt-1.5 opacity-75">Easiest way: {skill.way}</div>}
      <button type="button" data-academy-open-keychain className="mt-1.5 min-h-[28px] font-bold underline underline-offset-2 opacity-85 hover:opacity-100" onClick={() => onOpenKeychain(skill.keys.find(id => keyState(id) !== 'have') || null)}>
        Open your keys
      </button>
    </div>
  )
}

function PartTitle({ number, children }: { number: number; children: ReactNode }) {
  return (
    <h3 className="mb-2 flex items-center gap-2 text-[16px] font-black leading-tight">
      <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-current text-[13px]">{number}</span>
      {children}
    </h3>
  )
}

export interface SkillPartsProps {
  skill: AcademySkill
  content: AcademyContent
  keyState: (id: string) => KeyState
  copyText: (text: string) => Promise<boolean>
  onOpenKeychain: (focus: string | null) => void
  onPickSkill: (id: string) => void
  /** What this computer still lacks for it, over the keys. */
  missing?: ReactNode
  /** A last line for the prompt, shown and copied with it. */
  promptTail?: string
  /** Body: the harnesses found on this computer. */
  harnesses?: readonly string[]
}

export function SkillParts({ skill, content, keyState, copyText, onOpenKeychain, onPickSkill, missing, promptTail, harnesses }: SkillPartsProps) {
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle')
  useEffect(() => { setCopied('idle') }, [skill.id])
  const prompt = promptTail ? `${skill.prompt}\n\n${promptTail}` : skill.prompt
  return (
    <div className="flex flex-col gap-3 text-[14px] leading-relaxed">
      <KitCard data-skill-part="give">
        <PartTitle number={1}>Give this to your agent</PartTitle>
        {missing}
        {skill.id === 'body' && <Harnesses installed={harnesses} />}
        <SkillKeys skill={skill} content={content} keyState={keyState} onOpenKeychain={onOpenKeychain} />
        <div
          tabIndex={0}
          data-workshop="prompt"
          className="select-text whitespace-pre-wrap rounded-md border px-3 py-2.5 text-[14.5px] leading-relaxed"
          style={{ borderColor: 'color-mix(in srgb, currentColor 30%, transparent)', background: 'color-mix(in srgb, currentColor 7%, transparent)' }}
        >
          {prompt}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <KitButton variant="primary" data-academy-copy data-workshop-copy onClick={() => { void copyText(prompt).then(ok => setCopied(ok ? 'copied' : 'failed')) }}>
            {copied === 'copied' ? 'Copied ✓' : 'Copy'}
          </KitButton>
          <span role="status" className="opacity-80">
            {copied === 'copied' ? 'Paste it into your agent’s chat.' : copied === 'failed' ? 'Mark the text above and copy it with your keyboard.' : ''}
          </span>
        </div>
        {skill.menu && skill.menu.length > 0 && (
          <div data-academy-menu className="mt-3">
            <SkillLabel>Your agent asks you about</SkillLabel>
            <ul className="flex flex-col gap-1">
              {skill.menu.map(item => <li key={item.label}><b>{item.label}:</b> {item.options}</li>)}
            </ul>
          </div>
        )}
      </KitCard>

      <KitCard data-skill-part="see">
        <PartTitle number={2}>See it work</PartTitle>
        <SkillLabel>What you should see</SkillLabel>
        <p data-skill-proof className="text-[14.5px]">{skill.proof}</p>
        {skill.tryIt && (
          <div data-skill-try className="mt-2.5">
            <SkillLabel>Try it</SkillLabel>
            <p className="text-[14.5px]">{skill.tryIt}</p>
          </div>
        )}
      </KitCard>

      {skill.good && skill.good.length > 0 && (
        <KitCard data-skill-good>
          <SkillLabel>Good to have</SkillLabel>
          <ul className="flex flex-col gap-1.5">
            {skill.good.map(item => {
              const other = content.skills.find(candidate => candidate.id === item.skill)
              const name = other?.name || GOOD_NAMES[item.skill]
              if (!name) return null
              return (
                <li key={item.skill} className="flex flex-wrap items-center gap-2">
                  {other ? <KitChip data-skill-good-open={item.skill} onClick={() => onPickSkill(item.skill)}>{name}</KitChip> : <b>{name}</b>}
                  <span>{item.text}</span>
                </li>
              )
            })}
          </ul>
        </KitCard>
      )}
    </div>
  )
}

/** Skills of the full tree that the starter path can name as good to have. */
const GOOD_NAMES: Record<string, string> = { face: 'Has your face', passwords: 'Password manager' }

/** Under a sheet's panel: see-through glass and the textured frames need a dark ground over the map; parchment brings its own paper. */
export function sheetBack(kit: string): string {
  return kit === 'parchment' ? '' : 'rounded-xl bg-[#0b0f18]'
}
