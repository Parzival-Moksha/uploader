'use client'

// ═══════════════════════════════════════════════════════════════════════════════
// EXPERIMENTS TAB — things to try before they become the default.
// Each experiment is its own section component, so several agents can add one
// without editing each other's code.
// ═══════════════════════════════════════════════════════════════════════════════

import { IntroOverlayExperiment } from '@/components/forge/splash/IntroOverlayExperiment'
import { AnimationsExperiment } from '../AnimationsExperiment'
import { KitSamples } from '@/components/ui-kit/KitSamples'
import { RailLookExperiment } from '@/components/game-menu/RailLookExperiment'
import { OneModeExperiment } from '@/components/forge/one-mode/OneModeExperiment'
import { ONE_MODE_IN_THIS_EDITION } from '@/lib/one-mode/one-mode'

export function ExperimentsTab() {
  return (
    <div className="space-y-6 text-white">
      <KitSamples />
      {/* Not in the package until the owner has tried one mode (Anorak, 30 Nov) */}
      {ONE_MODE_IN_THIS_EDITION && <OneModeExperiment />}
      <AnimationsExperiment />
      <RailLookExperiment />
      <IntroOverlayExperiment />
    </div>
  )
}
