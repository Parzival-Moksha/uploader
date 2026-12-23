'use client'

import { useLayoutEffect, useState, type ReactNode } from 'react'
import { KitButton, KitCard, KitChip, KitSelectField, KitTextField } from '@/components/ui-kit'
import { Roll } from '@/components/ui-kit/Roll'
import { OfflineNotice, ONLINE_CSS, OnlineNotice, ScopeSwitch } from './OnlineScope'
import { useOnlineAction, type MissionStatus, type OnlineControls, type OnlineMission, type OnlineUI } from './online-ui'
import { cleanText } from './online-forms'
import { cleanOnlineText, formatOnlineMissionPrompt, ONLINE_LIMITS } from '@/lib/collab/collab-online-types'

const statuses = [
  { value: 'open', label: 'Open' },
  { value: 'in-progress', label: 'In progress' },
  { value: 'done', label: 'Done' },
] as const

type Draft = { title: string; notes: string }
type Composer = { draft: Draft | null; write: (draft: Draft | null) => void }

function MissionForm({ controls, draft, write, close }: Composer & { controls: OnlineControls; close: () => void }) {
  const { title, notes } = draft ?? { title: '', notes: '' }
  return (
    <KitCard>
      <form className="space-y-2" autoComplete="off" onSubmit={async e => {
        e.preventDefault()
        const cleanTitle = cleanText(title, 120).trim()
        if (!cleanTitle || controls.busy) return
        if (await controls.send({ type: 'add-mission', title: cleanTitle, notes: cleanText(notes, 500).trim() })) close()
      }}>
        <KitTextField label="Mission title" required maxLength={120} value={title} disabled={controls.busy}
          onChange={e => write({ title: e.target.value, notes })} />
        <KitTextField label="Notes (optional)" multiline maxLength={500} value={notes} disabled={controls.busy}
          onChange={e => write({ title, notes: e.target.value })} hint="Plain text shared with everyone online." />
        <div className="online-actions">
          <KitButton type="submit" variant="primary" disabled={!cleanText(title, 120).trim() || controls.busy}>Add mission</KitButton>
          <KitButton disabled={controls.busy} onClick={close}>Cancel</KitButton>
        </div>
      </form>
    </KitCard>
  )
}

interface MissionReviewSnapshot {
  id: string
  num: number
  title: string
  notes: string
  author: string
  updatedAt: number
  stamped: string
}

function buildReviewSnapshot(m: OnlineMission): MissionReviewSnapshot | null {
  if (!m.num || m.num < 1 || typeof m.updatedAt !== 'number') return null
  const formatted = formatOnlineMissionPrompt({
    num: m.num,
    title: m.title,
    notes: m.notes,
    author: m.createdByName || 'Unknown',
  })
  if (!formatted.ok) return null
  return {
    id: m.id,
    num: formatted.num,
    title: formatted.title,
    notes: formatted.notes,
    author: formatted.author,
    updatedAt: m.updatedAt,
    stamped: formatted.stamped,
  }
}

/** Entirely separate from the local workbook. Text nodes only, including names and notes. */
export function OnlineMissions({ ui, controls, draft, write }: Composer & { ui: OnlineUI; controls: OnlineControls }) {
  const [filter, select] = useState<'all' | MissionStatus>('all')
  const [adding, setAdding] = useState(!!draft)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [review, setReview] = useState<MissionReviewSnapshot | null>(null)
  const rows = ui.missions.filter(m => filter === 'all' || filter === m.status)
  const liveForReview = review ? ui.missions.find(m => m.id === review.id) || null : null
  const reviewChanged = Boolean(
    review && (
      !liveForReview
      || liveForReview.updatedAt !== review.updatedAt
      || (cleanOnlineText(liveForReview.title, ONLINE_LIMITS.missionTitle, false) ?? '') !== review.title
      || (cleanOnlineText(liveForReview.notes, ONLINE_LIMITS.missionNotes, true) ?? '') !== review.notes
      || (cleanOnlineText(liveForReview.createdByName || '', ONLINE_LIMITS.personName, false) || 'Unknown').replace(/"/g, "'").replace(/\]/g, ')') !== review.author
    ),
  )

  const openBuilderReview = (m: OnlineMission) => {
    const snap = buildReviewSnapshot(m)
    if (snap) setReview(snap)
  }
  return (
    <div className="space-y-3 pb-3" data-online-missions="">
      <div className="online-row">
        <h2 className="kit-panel-title">Online Missions</h2>
        <KitButton variant="primary" disabled={controls.busy} aria-expanded={adding}
          onClick={() => setAdding(!adding)}>{adding ? 'Hide draft' : draft ? 'Resume draft' : '+ New mission'}</KitButton>
      </div>
      <Roll open={adding}>
        {adding && <MissionForm controls={controls} draft={draft} write={write}
          close={() => { write(null); setAdding(false); select('all') }} />}
      </Roll>
      {review && (
        <KitCard data-mission-agent-confirm="">
          <div className="space-y-2">
            <h3 className="online-heading">Start isolated builder for Mission #{review.num}?</h3>
            <p className="kit-hint">
              Starts a fresh, isolated Claude builder in a brand-new temporary copy of the Oasis repository (tracked files only — no .env, no keys, no database, never edits your live folder). Tools: Read, Write, Edit, Glob, Grep only.
            </p>
            {reviewChanged && (
              <div className="rounded border border-amber-400/50 bg-amber-500/15 p-2 text-xs" data-mission-stale-warning="">
                {liveForReview
                  ? 'This mission changed while you were reviewing it. Review the updated text before starting.'
                  : 'This mission was removed from the board.'}
              </div>
            )}
            <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded border border-white/15 bg-black/30 p-2 text-xs" data-mission-prompt-preview="">
              {review.stamped}
            </pre>
            <div className="online-actions">
              {reviewChanged && liveForReview ? (
                <KitButton
                  variant="primary"
                  disabled={controls.busy}
                  onClick={() => {
                    const next = buildReviewSnapshot(liveForReview)
                    if (next) setReview(next)
                  }}
                >
                  Review updated text
                </KitButton>
              ) : (
                <KitButton
                  variant="primary"
                  disabled={controls.busy || reviewChanged}
                  onClick={async () => {
                    const ok = await controls.send({
                      type: 'run-mission-agent',
                      id: review.id,
                      num: review.num,
                      expectedUpdatedAt: review.updatedAt,
                      expectedTitle: review.title,
                      expectedNotes: review.notes,
                      expectedAuthor: review.author,
                      confirmedPrompt: review.stamped,
                    })
                    if (ok) setReview(null)
                  }}
                >
                  Confirm &amp; start builder
                </KitButton>
              )}
              <KitButton disabled={controls.busy} onClick={() => setReview(null)}>Cancel</KitButton>
            </div>
          </div>
        </KitCard>
      )}
      <div className="online-actions" role="group" aria-label="Filter online missions">
        <KitChip pressed={filter === 'all'} onClick={() => select('all')}>All · {ui.missions.length}</KitChip>
        {statuses.map(s => <KitChip key={s.value} pressed={filter === s.value} onClick={() => select(s.value)}>{s.label}</KitChip>)}
      </div>
      {!rows.length && <KitCard>{ui.missions.length ? 'No missions with this status.' : 'No shared missions yet.'}</KitCard>}
      {rows.map(m => {
        const cleanTitle = cleanText(m.title, 120)
        const numPrefix = m.num && m.num > 0 ? `#${m.num} ` : ''
        const author = cleanText(m.createdByName || '', 32)
        const assignee = cleanText(m.assigneeName || '', 32)
        const landed = Boolean(m.prNumber && m.prNumber > 0)
        return (
          <KitCard key={m.id} data-online-mission="">
            <div className="online-row">
              <div className="min-w-0 flex-[1_1_260px]">
                <h3 className="online-heading">{numPrefix}{cleanTitle}</h3>
                <p className="kit-hint">
                  {assignee || 'Unclaimed'}{author ? ` · by ${author}` : ''}
                </p>
              </div>
              <div className="online-actions">
                {ui.canRunMissionAgent && !landed && m.num && m.num > 0 && typeof m.updatedAt === 'number' && (
                  <KitChip
                    disabled={controls.busy}
                    aria-label={'Build ' + cleanTitle + ' in new agent'}
                    onClick={() => openBuilderReview(m)}
                  >
                    Build in new agent
                  </KitChip>
                )}
                {m.canClaim && <KitChip disabled={controls.busy} aria-label={'Claim ' + cleanTitle}
                  onClick={() => void controls.send({ type: 'claim', id: m.id })}>Claim</KitChip>}
                {m.canSetStatus ? (
                  <KitSelectField aria-label={'Status of ' + cleanTitle} disabled={controls.busy} value={m.status}
                    onChange={e => {
                      const status = statuses.find(s => s.value === e.target.value)?.value
                      if (status && status !== m.status) void controls.send({ type: 'status', id: m.id, status })
                    }}>
                    {statuses.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </KitSelectField>
                ) : <span className="kit-label">{statuses.find(s => s.value === m.status)?.label}</span>}
              </div>
            </div>
            {m.notes && <p className="online-description mt-2 whitespace-pre-wrap">{cleanText(m.notes, 500)}</p>}
            {m.claimCode && (
              <div className="mt-2 rounded border border-white/15 bg-black/20 p-2" data-mission-claim-code="">
                <div className="online-row">
                  <div className="min-w-0">
                    <span className="kit-label">Your private PR code: </span>
                    <code className="text-xs">{cleanText(m.claimCode, 40)}</code>
                  </div>
                  <KitChip
                    onClick={() => {
                      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText && m.claimCode) {
                        void navigator.clipboard.writeText(m.claimCode).then(() => {
                          setCopiedId(m.id)
                          setTimeout(() => setCopiedId(prev => (prev === m.id ? null : prev)), 2000)
                        }).catch(() => {})
                      }
                    }}
                  >
                    {copiedId === m.id ? 'Copied' : 'Copy code'}
                  </KitChip>
                </div>
                <p className="kit-hint mt-1">
                  Put this code in your pull request description. It shows the pull request is yours — XP is awarded once when the pull request lands.
                </p>
              </div>
            )}
            {landed && (
              <p className="kit-hint mt-2" data-mission-landed="">
                Landed PR #{m.prNumber}{m.landedByGithub ? ` · @${cleanText(m.landedByGithub, 40)}` : ''}{m.xpAwarded && m.xpAwarded > 0 ? (m.xpPendingCap ? ` · +${m.xpAwarded} XP (held by the XP limit)` : ` · +${m.xpAwarded} XP`) : ''}
              </p>
            )}
          </KitCard>
        )
      })}
    </div>
  )
}

// Several Mindcraft surfaces can be open together. Keep the fence up until the last
// board closes, including while connecting. Render no shared text before it is up.
let visibleBoards = 0
function SharedBoard({ ui, controls, children }: { ui: OnlineUI; controls: OnlineControls; children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const fence = ui.setMissionsVisible
  useLayoutEffect(() => {
    if (!visibleBoards) fence(true)
    visibleBoards++
    setReady(true)
    return () => { if (--visibleBoards === 0) fence(false) }
  }, [fence])
  if (!ready) return null
  return (
    <div className="online-area min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
      <OnlineNotice controls={controls} />
      {ui.connected ? children : <OfflineNotice missions />}
    </div>
  )
}

export function MissionScopes({ ui, children }: { ui: OnlineUI; children: ReactNode }) {
  const [online, choose] = useState(false)
  const controls = useOnlineAction(ui)
  // Keep the draft in this window while it shows Local. Never persist it or share it across logins.
  const [saved, save] = useState<{ generation: number; draft: Draft } | null>(null)
  const draft = ui.connected && saved?.generation === ui.generation ? saved.draft : null
  useLayoutEffect(() => {
    if (saved && !draft) save(null)
  }, [saved, draft])
  const write = (value: Draft | null) => save(prev => value ? { generation: ui.generation, draft: value }
    : prev?.generation === ui.generation ? null : prev)
  return (
    <div className="flex h-full min-h-0 flex-col">
      <style>{ONLINE_CSS}</style>
      <div className="online-area shrink-0 pr-12">
        <ScopeSwitch ui={ui} online={online} choose={choose} controls={controls} />
      </div>
      {online ? (
        <SharedBoard ui={ui} controls={controls}>
          <OnlineMissions key={ui.generation} ui={ui} controls={controls} draft={draft} write={write} />
        </SharedBoard>
      ) : <div className="min-h-0 flex-1">{children}</div>}
    </div>
  )
}
