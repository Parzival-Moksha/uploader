// ░▒▓ PICKING COHERE NANO IS THE YES TO ITS DOWNLOAD — even while the add-on's state is still loading ▓▒░
// Settings → Sound → Voice messages (LocalModelPicker.tsx). Merge Kid's hold on 78669dfd: a pick made before the
// engine said whether the add-on is there was saved, but its download never started. Now the wish is kept while the
// state loads; once it arrives and the add-on is missing, the download starts. Picking another model drops the wish.

export type CohereAddonStateName = 'ready' | 'installing' | 'failed' | 'idle' | 'unavailable' | 'unknown'
export interface InstallStep { install: boolean; keep: boolean }

/** He picked Cohere: download now when the add-on is known missing; keep the wish while its state is still loading. */
export function onCoherePicked(state: CohereAddonStateName): InstallStep {
  if (state === 'idle') return { install: true, keep: false }
  if (state === 'unknown') return { install: false, keep: true }
  return { install: false, keep: false } // ready, already installing, failed (its own Try again), or no engine
}

/** The add-on's state arrived: a kept wish downloads when it is missing, waits while still unknown, else ends. */
export function onCohereState(state: CohereAddonStateName, kept: boolean): InstallStep {
  if (!kept) return { install: false, keep: false }
  if (state === 'unknown') return { install: false, keep: true }
  return { install: state === 'idle', keep: false }
}
