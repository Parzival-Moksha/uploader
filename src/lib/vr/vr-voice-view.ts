// What the shared VR agent window shows of an agent's voice: the composer's voice typing line and the voice message
// controls (Anorak 6 Dec 13:16: 'the composer, voice typing with the words appearing while he talks (the desktop's
// dictation state, shared, not a copy), and the voice message controls (record, the timer, send, keep, the draft)').
// Pure: the rows come from VoiceMessage.voiceMessageList(), the dictation from village-dictation.dictationView().

export type VRTakeOwner = 'desktop' | 'xr-grip' | 'xr-panel'
export interface VRVoiceRow {
  id: string
  owner: VRTakeOwner
  agentId: string
  phase: 'idle' | 'recording' | 'sending' | 'unsent'
  startedAt: number
  beforeMs: number
  durationMs: number
  interrupted: boolean
  takes: number
  mic: string | null
}

export interface VRVoiceView {
  /** The VR take recording for this agent now (the grip's or the panel's). A desktop take is never adopted, sent or
   *  thrown away from VR (quest-vr.md: 'never adopt/send desktop take'); it is only named in `desk`. */
  live: VRVoiceRow | null
  /** Its clock: the takes before it plus this one so far. */
  liveText: string
  /** Kept, not sent yet, oldest first: each can be sent or thrown away. */
  drafts: Array<VRVoiceRow & { label: string }>
  /** On their way. */
  sending: Array<VRVoiceRow & { label: string }>
  /** Offer Record only when the microphone is free and no take is starting. */
  canRecord: boolean
  /** The microphone the live take records on. */
  mic: string | null
  /** The desktop's own voice messages for this agent, named only: kept safe, sent from the desk. */
  desk: { recording: boolean; kept: number; line: string }
}

/** m:ss (h:mm:ss past an hour), like the desktop's clips. */
export function vrClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

const WHO: Record<VRTakeOwner, string> = { desktop: 'desk', 'xr-grip': 'grip', 'xr-panel': 'panel' }

export function vrVoiceView(rows: readonly VRVoiceRow[], agentId: string, now: number, starting = false): VRVoiceView {
  const all = rows.filter(r => r.agentId === agentId)
  const mine = all.filter(r => r.owner === 'xr-panel' || r.owner === 'xr-grip')
  const desk = all.filter(r => r.owner === 'desktop')
  const live = mine.find(r => r.phase === 'recording') || null
  const deskRecording = desk.some(r => r.phase === 'recording')
  const deskKept = desk.filter(r => r.phase === 'unsent').length
  const label = (r: VRVoiceRow) => `${vrClock(r.durationMs)}${r.takes > 1 ? ` · ${r.takes} takes` : ''} · ${WHO[r.owner]}${r.interrupted ? ' · cut off by a reload' : ''}`
  const byStart = (a: VRVoiceRow, b: VRVoiceRow) => a.startedAt - b.startedAt
  return {
    live,
    liveText: live ? vrClock(live.beforeMs + Math.max(0, now - live.startedAt)) : '',
    drafts: mine.filter(r => r.phase === 'unsent').sort(byStart).map(r => ({ ...r, label: label(r) })),
    sending: mine.filter(r => r.phase === 'sending').sort(byStart).map(r => ({ ...r, label: label(r) })),
    canRecord: !rows.some(r => r.phase === 'recording') && !starting,
    mic: live?.mic ?? null,
    desk: {
      recording: deskRecording,
      kept: deskKept,
      line: deskRecording ? 'Recording at the desk. Finish there first.'
        : deskKept ? `${deskKept === 1 ? 'One voice message' : `${deskKept} voice messages`} kept at the desk: send ${deskKept === 1 ? 'it' : 'them'} from there`
        : '',
    },
  }
}

/** Reserve just one row above Voice Message, regardless of how many takes survived a reload.
 * Bind every trigger to the exact recording displayed when it went down. */
export function vrDraftBar(drafts: VRVoiceView['drafts'], selected: string | null, confirming: string | null) {
  const index = Math.max(0, drafts.findIndex(d => d.id === selected))
  const draft = drafts[index]
  if (!draft) return null
  const { id, owner, agentId, durationMs, interrupted } = draft
  const count = drafts.length > 1 ? ` ${index + 1}/${drafts.length}` : ''
  const confirm = confirming === id
  const title = confirm ? 'Discard this draft?' : `${interrupted ? 'Interrupted' : 'Draft'}${count} · ${vrClock(durationMs)}`
  const actions = confirm ? [
    { id: 'confirm:' + id, label: 'Discard draft', kind: 'red' as const },
    { id: 'cancel:' + id, label: 'Cancel' },
  ] : [
    { id: 'send:' + id, label: 'Send Draft', kind: 'gold' as const },
    { id: 'discard:' + id, label: 'Discard' },
    ...(count ? [{ id: 'next:' + id, label: 'Next' }] : []),
  ]
  return { row: { id, title, actions }, take: { id, owner, agentId }, next: drafts[(index + 1) % drafts.length].id }
}

export interface VRDictationLike {
  text: string
  listening: boolean
  settling: boolean
  level: number
  status: string
  error: string
  supported: boolean
}

export interface VRComposerView {
  micLabel: string
  micColor: string
  /** One short line under the box: what the mic does, or what went wrong. */
  line: string
  canSend: boolean
  canClear: boolean
  /** 0..1 for the level bar while he talks. */
  level: number
}

export function vrComposerView(d: VRDictationLike, sending = false): VRComposerView {
  const has = d.text.trim().length > 0
  return {
    micLabel: !d.supported ? 'No voice typing' : d.listening ? 'Stop voice typing' : d.settling ? 'Last words…' : 'Voice typing',
    micColor: d.listening ? '#f87171' : d.error ? '#fbbf24' : '#a5f3fc',
    line: d.error || (d.listening ? (d.status || 'Listening: the words appear as you talk') : d.settling ? 'Settling the last words' : has ? '' : 'Talk or type, then Send'),
    canSend: has && !sending,
    canClear: has && !sending,
    level: d.listening ? Math.max(0, Math.min(1, d.level)) : 0,
  }
}

/** A system overlay can take focus, tracking and both hands, then reset the reference space.
 * None of these events ends the session or means the user pressed Keep. */
export const VR_HAND_LOSS_REASONS: ReadonlySet<string> = new Set(['controller-disconnected', 'input-source-removed', 'tracking-lost', 'controller-source-changed'])
export function vrTakeEndsOn(origin: 'grip' | 'panel' | null, reason: string): boolean {
  return !(origin === 'panel' && (VR_HAND_LOSS_REASONS.has(reason) || reason === 'xr-focus-lost' || reason === 'reference-space-reset'))
}
