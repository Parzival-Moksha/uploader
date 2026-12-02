// What the Upgrade button shows for his own village (route: src/app/api/oasis/update/route.ts), from the build
// script's status (scripts/oasis-village-build.mjs status). Pure, so it is tested without a server.

export interface VillageStatus {
  mode: string
  serving: { dist: string; commit: string | null; at: string | null } | null
  ready: { dist: string; commit: string; at: string } | null
  head: string
  newerThanServing: number | null
  /** Commits past the ready copy (null with no ready copy). */
  newerThanReady?: number | null
  phase: string
  step: string | null
  /** waiting | building | checking | ready (the build script reads the heavy line's own lines). */
  stage?: string | null
  /** The last clean commit a Build press makes, and how many newer changes don't build yet (Merge Goat names it). */
  clean?: { commit: string; by: string | null; at: string | null; newer: number | null } | null
  startedAt: number | null
  error: string | null
}

function when(iso: string | null): string {
  if (!iso) return 'built at an unknown time'
  const d = new Date(iso)
  return `built ${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} ${d.toTimeString().slice(0, 5)}`
}

export function villageView(s: VillageStatus) {
  const running = s.serving
    ? { label: `${s.serving.commit || 'unknown commit'}, ${when(s.serving.at)}`, commit: s.serving.commit, at: s.serving.at, dist: s.serving.dist }
    : s.mode === 'built' ? null : { label: 'the dev server (hot reload)', commit: null, at: null, dist: null }
  const n = s.newerThanServing
  return {
    kind: 'village' as const,
    running,
    newer: n && n > 0 ? { label: `${n} newer commit${n === 1 ? '' : 's'}`, count: n } : null,
    // Past the newest build (the ready copy when there is one): what no build carries yet (upgradeSummary).
    unbuilt: s.ready ? (s.newerThanReady ?? null) : n,
    head: s.head,
    busy: ['building', 'proving', 'swapping'].includes(s.phase),
    phase: s.phase,
    step: s.step,
    stage: s.stage ?? null,
    clean: s.clean ?? null,
    startedAt: s.startedAt,
    ready: s.ready ? { commit: s.ready.commit, at: s.ready.at, dist: s.ready.dist } : null,
    error: s.error,
  }
}
