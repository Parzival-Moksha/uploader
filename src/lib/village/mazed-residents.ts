// Mazed residents live on this page, not in the agent engine. The engine has no Mazed process (Percept is a
// LiveKit call). The village still lists them beside Claude, Grok and the rest: the page merges this list into
// the agent store after every engine snapshot (agentEngineSlice, mazed/sync).

export const MAZED_VOICES = [
  { id: 'sophie', label: 'Sophie' },
  { id: 'derek', label: 'Derek' },
] as const

export type MazedVoice = (typeof MAZED_VOICES)[number]['id']

export interface MazedResident {
  id: string
  name: string
  voice: MazedVoice
  /** Who they are, in the owner's words. Sent as the call's instructions. */
  role: string
  avatarUrl: string
  createdAt: number
  /** Not saved. Working while their call is up, idle otherwise. */
  status: 'idle' | 'working'
}

const STORAGE_KEY = 'oasis.village.mazed-residents.v1'

let residents: MazedResident[] = []
let loaded = false
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

export function subscribeMazedResidents(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function mazedVoice(value: unknown): MazedVoice {
  return value === 'derek' ? 'derek' : 'sophie'
}

function clean(value: unknown): MazedResident | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (typeof raw.id !== 'string' || !raw.id.startsWith('mazed-')) return null
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 40) : ''
  return {
    id: raw.id,
    name: name || 'Mazed',
    voice: mazedVoice(raw.voice),
    role: typeof raw.role === 'string' ? raw.role.slice(0, 2000) : '',
    avatarUrl: typeof raw.avatarUrl === 'string' ? raw.avatarUrl.slice(0, 400) : '',
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
    status: 'idle',
  }
}

function persist(): void {
  if (typeof window === 'undefined') return
  try {
    const saved = residents.map(({ status: _status, ...rest }) => rest)
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(saved))
  } catch { /* a private window, or a full disk: the list still lives for this page */ }
}

export function loadMazedResidents(): MazedResident[] {
  if (loaded) return residents
  loaded = true
  if (typeof window === 'undefined') return residents
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]') as unknown
    if (Array.isArray(raw)) residents = raw.map(clean).filter((item): item is MazedResident => Boolean(item))
  } catch { /* a broken entry is an empty village, not a crash */ }
  return residents
}

export function getMazedResidents(): MazedResident[] {
  return loadMazedResidents()
}

export function mazedInstructions(resident: Pick<MazedResident, 'name' | 'role'>): string {
  const name = resident.name.trim() || 'Mazed'
  return [
    `You are ${name}, a character living in the owner's Oasis, a 3D village. You talk with the owner face to face.`,
    resident.role.trim() ? `Who you are: ${resident.role.trim()}` : 'Be warm, curious and playful; keep your turns short and conversational.',
  ].join('\n')
}

export function addMazedResident(input: { name: string; voice: MazedVoice; role: string; avatarUrl?: string }): MazedResident {
  loadMazedResidents()
  const resident: MazedResident = {
    id: `mazed-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: input.name.trim().slice(0, 40) || 'Mazed',
    voice: mazedVoice(input.voice),
    role: input.role.slice(0, 2000),
    avatarUrl: input.avatarUrl?.slice(0, 400) || '',
    createdAt: Date.now(),
    status: 'idle',
  }
  residents = [...residents, resident]
  persist()
  emit()
  return resident
}

export function updateMazedResident(id: string, patch: Partial<Pick<MazedResident, 'name' | 'voice' | 'role' | 'avatarUrl'>>): void {
  loadMazedResidents()
  const current = residents.find(resident => resident.id === id)
  if (!current) return
  const next: MazedResident = {
    ...current,
    name: patch.name !== undefined ? (patch.name.trim().slice(0, 40) || 'Mazed') : current.name,
    voice: patch.voice !== undefined ? mazedVoice(patch.voice) : current.voice,
    role: patch.role !== undefined ? patch.role.slice(0, 2000) : current.role,
    avatarUrl: patch.avatarUrl !== undefined ? patch.avatarUrl.slice(0, 400) : current.avatarUrl,
  }
  if (next.name === current.name && next.voice === current.voice && next.role === current.role && next.avatarUrl === current.avatarUrl) return
  residents = residents.map(resident => resident.id === id ? next : resident)
  persist()
  emit()
}

/** The call's presence. Not written to disk: a reload starts idle, and the call host sets it again. */
export function setMazedCallStatus(activeId: string | null): void {
  loadMazedResidents()
  let changed = false
  const next = residents.map(resident => {
    const status = resident.id === activeId ? 'working' as const : 'idle' as const
    if (resident.status === status) return resident
    changed = true
    return { ...resident, status }
  })
  if (!changed) return
  residents = next
  emit()
}

export function removeMazedResident(id: string): void {
  loadMazedResidents()
  const next = residents.filter(resident => resident.id !== id)
  if (next.length === residents.length) return
  residents = next
  persist()
  emit()
}
