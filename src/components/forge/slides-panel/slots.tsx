'use client'

// Two places in the PowerPoint panel that another file fills (order 1933: the magic button that builds a world around the slides).
// null draws nothing: no tab, no pill.

import type { ComponentType } from 'react'

import type { CatalogPlacement } from '@/lib/conjure/types'
import type { AlignmentId, SkyMoodId, WorldPresetId } from '@/lib/powerpoint-presets'
import type { SlidePlace } from '@/lib/slide-place'

export interface MagicSlotProps {
  worldId: string | null
  slides: CatalogPlacement[]
  places: SlidePlace[]
  preset: WorldPresetId
  alignment: AlignmentId
  sky: SkyMoodId
}

/** The first tab of the panel. It unmounts when another tab is chosen, so a running job lives in a store, not in here. */
export const MagicTab: ComponentType<MagicSlotProps> | null = null

/** A small status pill beside the panel's button while the panel is closed. */
export const MagicPill: ComponentType<MagicSlotProps> | null = null
