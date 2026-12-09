// Browser contract for Tyler's /api/studio/rules on e7871eed. No server imports or file copying.
import { studioHere } from './studio-client'

export const STUDIO_RECORDING_OPEN = 'oasis:studio-recording-open'
export const STUDIO_RULES_CHANGED = 'oasis:studio-rules-changed'
export const STUDIO_RULES_TEXT_MAX_BYTES = 64 * 1024
export interface StudioRulesSummary { recording: string | null; unread: string[] }
type Failure = { ok: false; error: string }
export type StudioRulesRead = { ok: true; file: string; text: string; rules: StudioRulesSummary } | Failure
export type StudioRulesSaved = { ok: true; file: string; rules: StudioRulesSummary } | Failure
export type StudioRecordingPointed = { ok: true; recording: string; rules: StudioRulesSummary } | Failure
export interface StudioRulesChange { kind: 'recording' | 'rules'; recording: string | null }

export function openStudioRecording(objectId: string): void {
  window.dispatchEvent(new CustomEvent(STUDIO_RECORDING_OPEN, { detail: { objectId } }))
}

async function request(method: 'GET' | 'PUT' | 'POST', body?: object, signal?: AbortSignal): Promise<Record<string, unknown> | Failure> {
  if (!studioHere()) return { ok: false, error: 'The Studio works in your own Oasis on your computer, not on the demo.' }
  try {
    const response = await fetch('/api/studio/rules', {
      method, cache: 'no-store', signal,
      ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
    })
    const data: unknown = await response.json().catch(() => null)
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, error: `The Studio did not return its rules (HTTP ${response.status}).` }
    const result = data as Record<string, unknown>
    if (!response.ok || result.ok !== true) return { ok: false, error: typeof result.error === 'string' ? result.error : `The Studio rules request failed (HTTP ${response.status}).` }
    return result
  } catch { return { ok: false, error: 'Could not reach the Studio rules file. Your text is still here.' } }
}

// One in-page mutation at a time: a path press must not race a whole-file Rules save.
let writing = false
async function mutate(method: 'PUT' | 'POST', body: object): Promise<Record<string, unknown> | Failure> {
  if (writing) return { ok: false, error: 'Another Studio change is still saving. Try again when it finishes.' }
  writing = true
  try { return await request(method, body) } finally { writing = false }
}

function summary(raw: unknown): StudioRulesSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rules = raw as Record<string, unknown>
  if (rules.recording !== null && typeof rules.recording !== 'string') return null
  if (!Array.isArray(rules.unread) || rules.unread.some(line => typeof line !== 'string')) return null
  return { recording: rules.recording, unread: rules.unread as string[] }
}

function changed(kind: StudioRulesChange['kind'], rules: StudioRulesSummary): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent<StudioRulesChange>(STUDIO_RULES_CHANGED, { detail: { kind, recording: rules.recording } }))
  }
}

/** The explicit guard excludes Failure from the success path, leaving the response record. */
function isFailure(data: Record<string, unknown> | Failure): data is Failure {
  return data.ok === false
}

export async function readStudioRules(signal?: AbortSignal): Promise<StudioRulesRead> {
  const data = await request('GET', undefined, signal)
  if (isFailure(data)) return data
  const rules = summary(data.rules)
  return typeof data.file === 'string' && typeof data.text === 'string' && rules
    ? { ok: true, file: data.file, text: data.text, rules }
    : { ok: false, error: 'The Studio returned an incomplete rules file.' }
}

export async function pointStudioRecording(recording: string): Promise<StudioRecordingPointed> {
  const data = await mutate('POST', { recording })
  if (isFailure(data)) return data
  const rules = summary(data.rules)
  if (typeof data.recording !== 'string' || !data.recording || !rules) return { ok: false, error: 'The Studio did not confirm the recording path.' }
  changed('recording', rules)
  return { ok: true, recording: data.recording, rules }
}

export async function saveStudioRules(text: string): Promise<StudioRulesSaved> {
  if (new TextEncoder().encode(text).byteLength > STUDIO_RULES_TEXT_MAX_BYTES) return { ok: false, error: 'Too long for the rules file (64 KB at most).' }
  const data = await mutate('PUT', { text })
  if (isFailure(data)) return data
  const rules = summary(data.rules)
  if (typeof data.file !== 'string' || !rules) return { ok: false, error: 'The Studio did not confirm the saved rules.' }
  changed('rules', rules)
  return { ok: true, file: data.file, rules }
}

/** Voice typing replaces the current selection and preserves all surrounding text. */
export function insertStudioDictation(value: string, transcript: string, start = value.length, end = start): string {
  const a = Math.max(0, Math.min(value.length, start)), b = Math.max(a, Math.min(value.length, end))
  return value.slice(0, a) + transcript + value.slice(b)
}
