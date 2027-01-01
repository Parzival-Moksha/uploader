'use client'

// ░▒▓ NEWCOMER MISSION STACK — Compact Theme-Native Plates + Painted Pictograms + 1.2s Epic Explosion & Meltout ▓▒░
// Order 1856 (Gina look/VFX/audio on top of Hustler ca1b2ddd3 logic):
// - Real theme plates matching the left rail buttons (Forged iron by default, Parchment paper, Glass pane, Terminal TUI).
// - Zero vertical left coloured bar. Compact 40px desktop / 34px phone single-line plates, narrower stack.
// - 5 custom hand-painted RPG pictograms (boots, arcane eye, winged lightning, brass coil spring, Anorak's wizard hat).
// - MOVE keeps W A S D small keys lighting up on desktop and smooth fill bar on phone; phone shows ONLY the current step.
// - 1.2s epic completion (CSS transform & opacity ONLY, zero per-frame React state updates, 60fps smooth):
//   0–240ms charge fill -> 220–600ms escalating buzz + glowing fracture cracks -> 580ms theme-material shard explosion
//   + sparks -> 600–1140ms molten meltout -> 940ms next card glides up smoothly.
// - prefers-reduced-motion: clean plain opacity fade.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { KitButton, KitPanel, useKitStyle } from '@/components/ui-kit'
import { useIsMobileOasis } from '@/components/forge/MobileOasisControls'
import { controlCode, controlCodes, keyShort } from '@/lib/controls/keybindings'
import { useControlCodes } from '@/lib/controls/use-keybindings'
import {
  ANORAK_WELCOME_LINE,
  dismissWelcomeAnorakGreeting,
  getWelcomeAnorakState,
  isNewcomerChecklistComplete,
  subscribeWelcomeAnorak,
} from '@/lib/first-quests/anorak-npc'
import { MOVE_DIRECTIONS, NEWCOMER_MISSIONS, stepKeyName, type MoveDirection, type NewcomerMissionId } from '@/lib/first-quests/basics'
import {
  getPointerDeviceKind,
  missionHintText,
  subscribePointerDeviceKind,
  type MissionKeyLabels,
  type PointerDeviceKind,
} from '@/lib/first-quests/device-input'
import {
  cancelFirstStepsAudio,
  playMissionCompleteSfx,
  playMissionIntroCue,
  playMoveProgressTick,
  preloadFirstStepsAudio,
} from '@/lib/first-quests/sfx'
import {
  closeFirstQuests,
  getFirstQuests,
  skipAllQuests,
  subscribeFirstQuests,
  type FirstQuests,
} from '@/lib/first-quests/state'

type BoxPhase = 'waiting' | 'done' | 'leaving' | 'gone'
export type MissionThemeStyle = ReturnType<typeof useKitStyle> | 'terminal'

export interface NewcomerMissionPreview {
  phases?: Partial<Record<NewcomerMissionId, BoxPhase>>
  moveDirs?: readonly MoveDirection[]
  moveFraction?: number
  device?: PointerDeviceKind
  kitStyle?: MissionThemeStyle
  showIntroSweep?: boolean
  greetingOpen?: boolean
  paidXpStep?: NewcomerMissionId | null
  /** Freeze CSS animations at a specific progress state for deterministic still captures. */
  freezeMotion?: boolean
  /** Optional preview sub-stage when freezeMotion is true: 'buzz' | 'explode' | 'melt'. */
  freezeStage?: 'buzz' | 'explode' | 'melt'
}

const TITLES: Record<NewcomerMissionId, string> = {
  move: 'MOVE',
  look: 'LOOK',
  dash: 'RUN',
  jump: 'JUMP',
  'talk-anorak': 'TALK TO ANORAK',
}

/** Custom hand-painted 64x64 transparent RPG pictograms (boots, arcane eye, winged lightning, brass spring, Anorak hat). */
export const MISSION_PICTOGRAMS: Record<NewcomerMissionId, string> = {
  move: '/ui/first-steps/move.webp',
  look: '/ui/first-steps/look.webp',
  dash: '/ui/first-steps/dash.webp',
  jump: '/ui/first-steps/jump.webp',
  'talk-anorak': '/ui/first-steps/talk-anorak.webp',
}

/** Compact right-aligned single-line action badge for non-MOVE desktop steps. */
function compactKeyBadge(id: NewcomerMissionId, device: PointerDeviceKind, keys: MissionKeyLabels): string {
  switch (id) {
    case 'look':
      if (device === 'phone') return 'SWIPE'
      if (device === 'trackpad') return 'DRAG GROUND'
      return 'RIGHT MOUSE DRAG'
    case 'dash': return device === 'phone' ? 'RUN' : (keys.run || 'SHIFT').toUpperCase()
    case 'jump': return device === 'phone' ? 'JUMP' : (keys.jump || 'SPACE').toUpperCase()
    case 'talk-anorak': return device === 'phone' ? 'TALK' : (keys.use || 'E').toUpperCase()
    default: return ''
  }
}

/** 14 jagged material shards launched from across the plate face on detonation (GPU transform + opacity ONLY). */
const SHARDS = [
  { x: '12%', y: '34%', w: 13, h: 9,  tx: '-96px', ty1: '-54px', ty2: '-12px', rot: '-210deg', clip: 'polygon(12% 0%, 100% 18%, 78% 100%, 0% 76%)', delay: 560 },
  { x: '24%', y: '68%', w: 11, h: 8,  tx: '-74px', ty1: '26px',  ty2: '72px',  rot: '-165deg', clip: 'polygon(0% 20%, 88% 0%, 100% 82%, 18% 100%)', delay: 568 },
  { x: '36%', y: '24%', w: 14, h: 9,  tx: '-44px', ty1: '-68px', ty2: '-20px', rot: '-128deg', clip: 'polygon(20% 0%, 96% 12%, 82% 100%, 0% 68%)', delay: 556 },
  { x: '48%', y: '54%', w: 15, h: 10, tx: '-16px', ty1: '-76px', ty2: '-24px', rot: '142deg',  clip: 'polygon(6% 14%, 100% 0%, 90% 94%, 14% 100%)', delay: 552 },
  { x: '60%', y: '26%', w: 13, h: 9,  tx: '34px',  ty1: '-70px', ty2: '-18px', rot: '175deg',  clip: 'polygon(0% 12%, 82% 0%, 100% 78%, 22% 100%)', delay: 558 },
  { x: '74%', y: '66%', w: 12, h: 9,  tx: '72px',  ty1: '22px',  ty2: '76px',  rot: '198deg',  clip: 'polygon(14% 0%, 100% 24%, 76% 100%, 0% 82%)', delay: 566 },
  { x: '86%', y: '36%', w: 13, h: 8,  tx: '104px', ty1: '-46px', ty2: '4px',   rot: '230deg',  clip: 'polygon(0% 0%, 94% 28%, 74% 100%, 12% 84%)',  delay: 562 },
  { x: '18%', y: '52%', w: 9,  h: 7,  tx: '-110px', ty1: '-12px', ty2: '34px', rot: '-260deg', clip: 'polygon(0% 30%, 75% 0%, 100% 75%, 20% 100%)', delay: 572 },
  { x: '32%', y: '76%', w: 10, h: 7,  tx: '-38px', ty1: '42px',  ty2: '92px',  rot: '-140deg', clip: 'polygon(10% 0%, 100% 15%, 80% 100%, 0% 70%)', delay: 574 },
  { x: '52%', y: '74%', w: 11, h: 7,  tx: '12px',  ty1: '48px',  ty2: '98px',  rot: '155deg',  clip: 'polygon(0% 15%, 90% 0%, 100% 85%, 16% 100%)', delay: 570 },
  { x: '68%', y: '30%', w: 10, h: 7,  tx: '64px',  ty1: '-62px', ty2: '-12px', rot: '205deg',  clip: 'polygon(18% 0%, 100% 20%, 84% 100%, 0% 80%)', delay: 564 },
  { x: '84%', y: '62%', w: 10, h: 7,  tx: '112px', ty1: '-6px',  ty2: '42px',  rot: '248deg',  clip: 'polygon(0% 20%, 86% 0%, 100% 80%, 10% 100%)', delay: 576 },
  { x: '44%', y: '38%', w: 9,  h: 6,  tx: '-58px', ty1: '-40px', ty2: '10px',  rot: '-190deg', clip: 'polygon(22% 0%, 100% 10%, 78% 100%, 0% 90%)', delay: 565 },
  { x: '62%', y: '48%', w: 9,  h: 6,  tx: '54px',  ty1: '-32px', ty2: '18px',  rot: '184deg',  clip: 'polygon(0% 10%, 80% 0%, 100% 90%, 20% 100%)', delay: 567 },
] as const

/** 12 high-velocity glowing sparks shooting out past the shards at detonation. */
const SPARKS = [
  { tx: '-124px', ty: '-48px', rot: '-158deg', delay: 550 },
  { tx: '-82px',  ty: '-74px', rot: '-136deg', delay: 555 },
  { tx: '-26px',  ty: '-82px', rot: '-104deg', delay: 548 },
  { tx: '34px',   ty: '-80px', rot: '-68deg',  delay: 552 },
  { tx: '92px',   ty: '-62px', rot: '-34deg',  delay: 556 },
  { tx: '132px',  ty: '-18px', rot: '-8deg',   delay: 554 },
  { tx: '122px',  ty: '36px',  rot: '18deg',   delay: 560 },
  { tx: '76px',   ty: '68px',  rot: '44deg',   delay: 562 },
  { tx: '18px',   ty: '78px',  rot: '76deg',   delay: 558 },
  { tx: '-48px',  ty: '74px',  rot: '122deg',  delay: 564 },
  { tx: '-104px', ty: '46px',  rot: '154deg',  delay: 560 },
  { tx: '-130px', ty: '8px',   rot: '176deg',  delay: 554 },
] as const

/** Collapse lower slots at 940ms (after charge 0-240ms + buzz/cracks 220-600ms + explode/meltout 580-940ms). */
const SLOT_SHIFT_MS = 940
/** Unmount cleanly right after the 1.2s finish + meltout completes. */
const UNMOUNT_MS = 1260
/** Intro eyeball-catch sweep duration. */
const INTRO_MS = 1850

const MISSION_CSS = `
/* ── Compact Single-Line Geometry & Theme-Native Plates (Forged default, Parchment, Glass, Terminal) ── */
.fs-stack {
  --fs-card-w: 208px;
  --fs-card-h: 40px;
  --fs-stride: 45px;
  --fs-title-font: var(--font-cinzel, 'Cinzel', 'Palatino Linotype', Palatino, Georgia, serif);
  --fs-ui-font: var(--font-space-grotesk, 'Space Grotesk', system-ui, sans-serif);

  /* Forged (default): exact hammered iron-and-gold plate language of the left rail */
  --fs-title-ink: #f1dca8;
  --fs-sub-ink: rgba(236, 222, 190, 0.78);
  --fs-key-bg: rgba(14, 13, 16, 0.72);
  --fs-key-border: rgba(201, 162, 86, 0.48);
  --fs-key-ink: #e9cf8f;
  --fs-key-lit-bg: rgba(52, 211, 153, 0.28);
  --fs-key-lit-border: #6ee7b7;
  --fs-key-lit-ink: #ecfdf5;
  --fs-charge-grad: linear-gradient(90deg, rgba(245,158,11,0.34), rgba(251,191,36,0.62) 60%, rgba(110,231,183,0.72));
  --fs-crack-core: #fff7d6;
  --fs-crack-glow: #f59e0b;
  --fs-blast-grad: radial-gradient(circle, rgba(255,248,214,0.95) 0%, rgba(245,158,11,0.65) 40%, rgba(52,211,153,0.28) 68%, transparent 82%);
  --fs-ring-color: #fde68a;
  --fs-shard-bg: linear-gradient(135deg, #4b453d 0%, #232024 55%, #121014 100%);
  --fs-shard-edge: inset 0 0 0 1px rgba(245, 201, 106, 0.85), 0 0 8px rgba(245, 158, 11, 0.65);
  --fs-spark-a: #fde047;
  --fs-spark-b: #6ee7b7;
  --fs-melt-grad: linear-gradient(180deg, rgba(251,191,36,0.0) 0%, rgba(251,191,36,0.68) 45%, rgba(255,248,214,0.92) 72%, rgba(245,158,11,0.0) 100%);
  --fs-header-bg: rgba(18, 15, 12, 0.84);
  --fs-header-border: rgba(201, 162, 86, 0.5);
  --fs-header-ink: #f1dca8;
  --fs-beacon-color: rgba(245, 201, 106, 0.88);
  --fs-beacon-glow: rgba(245, 158, 11, 0.42);
}

/* FORGED: real painted iron-and-gem rail plate */
.fs-stack[data-kit-style="forged"] .fs-plate {
  border: 8px solid transparent;
  border-image: url(/ui/rail/plate-silver.png) 46 fill / 8px 10px / 2px round;
  border-radius: 0;
  background: none;
  filter: drop-shadow(0 4px 6px rgba(0,0,0,0.58));
}
.fs-stack[data-kit-style="forged"] .fs-plate[data-state="partial"] {
  border-image-source: url(/ui/rail/plate-gold.png);
  filter: drop-shadow(0 4px 7px rgba(0,0,0,0.6)) drop-shadow(0 0 8px rgba(245,201,106,0.45));
}
.fs-stack[data-kit-style="forged"] .fs-plate[data-state="done"],
.fs-stack[data-kit-style="forged"] .fs-plate[data-state="leaving"] {
  border-image-source: url(/ui/rail/plate-green.png);
  filter: drop-shadow(0 4px 8px rgba(0,0,0,0.62)) drop-shadow(0 0 14px rgba(245,201,106,0.7));
}
.fs-stack[data-kit-style="forged"] .fs-title {
  background: linear-gradient(180deg, #fff3cf 0%, #e9c877 58%, #b98a3a 100%);
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  filter: drop-shadow(0 1px 0 rgba(0,0,0,0.95));
}

/* PARCHMENT: torn antique paper strip + dark oak ink + paper-scrap explosion */
.fs-stack[data-kit-style="parchment"] {
  --fs-title-ink: #241205;
  --fs-sub-ink: #5c3208;
  --fs-key-bg: rgba(110, 68, 24, 0.14);
  --fs-key-border: rgba(110, 68, 24, 0.52);
  --fs-key-ink: #341a06;
  --fs-key-lit-bg: #166534;
  --fs-key-lit-border: #14532d;
  --fs-key-lit-ink: #f0fdf4;
  --fs-charge-grad: linear-gradient(90deg, rgba(180,83,9,0.22), rgba(217,119,6,0.42) 60%, rgba(22,163,74,0.38));
  --fs-crack-core: #fef3c7;
  --fs-crack-glow: #b45309;
  --fs-blast-grad: radial-gradient(circle, rgba(254,243,199,0.95) 0%, rgba(217,119,6,0.58) 45%, rgba(180,83,9,0.22) 72%, transparent 85%);
  --fs-ring-color: #b45309;
  --fs-shard-bg: linear-gradient(135deg, #f7ead0 0%, #dfc28e 65%, #b89052 100%);
  --fs-shard-edge: inset 0 0 0 1px rgba(120, 53, 15, 0.85), 0 2px 5px rgba(45, 20, 5, 0.45);
  --fs-spark-a: #d97706;
  --fs-spark-b: #16a34a;
  --fs-melt-grad: linear-gradient(180deg, rgba(180,83,9,0) 0%, rgba(180,83,9,0.55) 50%, rgba(254,243,199,0.9) 75%, rgba(180,83,9,0) 100%);
  --fs-header-bg: rgba(242, 224, 186, 0.94);
  --fs-header-border: rgba(110, 68, 24, 0.55);
  --fs-header-ink: #241205;
  --fs-beacon-color: rgba(180, 83, 9, 0.85);
  --fs-beacon-glow: rgba(217, 119, 6, 0.38);
}
.fs-stack[data-kit-style="parchment"] .fs-plate {
  border: 1px solid rgba(110, 68, 24, 0.55);
  border-radius: 3px;
  background: var(--kit-parchment-strip, linear-gradient(180deg, #f5e7c6 0%, #e4ca96 55%, #d6b67c 100%));
  box-shadow: inset 0 1px 0 rgba(255, 250, 232, 0.8), inset 0 -1px 0 rgba(110, 68, 24, 0.25);
  filter: drop-shadow(0 3px 5px rgba(24, 12, 4, 0.52));
}
.fs-stack[data-kit-style="parchment"] .fs-plate[data-state="partial"] {
  border-color: #9a3412;
  filter: drop-shadow(0 3px 6px rgba(24, 12, 4, 0.58)) drop-shadow(0 0 6px rgba(217,119,6,0.45));
}
.fs-stack[data-kit-style="parchment"] .fs-plate[data-state="done"],
.fs-stack[data-kit-style="parchment"] .fs-plate[data-state="leaving"] {
  border-color: #166534;
  filter: drop-shadow(0 3px 6px rgba(24, 12, 4, 0.58)) drop-shadow(0 0 12px rgba(22,163,74,0.5));
}

/* GLASS: frosted translucent midnight pane + Orbitron display (with safe CSS var fallback on pre-themes bases) + crystal shard explosion */
.fs-stack[data-kit-style="glass"] {
  --fs-title-font: var(--font-orbitron, 'Orbitron', var(--font-space-grotesk, 'Space Grotesk'), system-ui, sans-serif);
  --fs-title-ink: #f6fbff;
  --fs-sub-ink: #bae6fd;
  --fs-key-bg: rgba(255, 255, 255, 0.08);
  --fs-key-border: rgba(210, 236, 255, 0.36);
  --fs-key-ink: #e0f2fe;
  --fs-key-lit-bg: rgba(56, 189, 248, 0.38);
  --fs-key-lit-border: #7dd3fc;
  --fs-key-lit-ink: #ffffff;
  --fs-charge-grad: linear-gradient(90deg, rgba(56,189,248,0.28), rgba(125,211,252,0.55) 60%, rgba(167,243,208,0.65));
  --fs-crack-core: #ffffff;
  --fs-crack-glow: #38bdf8;
  --fs-blast-grad: radial-gradient(circle, rgba(255,255,255,0.95) 0%, rgba(125,211,252,0.7) 42%, rgba(56,189,248,0.24) 72%, transparent 86%);
  --fs-ring-color: #7dd3fc;
  --fs-shard-bg: linear-gradient(135deg, rgba(240,249,255,0.95) 0%, rgba(125,211,252,0.75) 55%, rgba(14,116,144,0.68) 100%);
  --fs-shard-edge: inset 0 0 0 1px rgba(255, 255, 255, 0.92), 0 0 10px rgba(56, 189, 248, 0.72);
  --fs-spark-a: #e0f2fe;
  --fs-spark-b: #38bdf8;
  --fs-melt-grad: linear-gradient(180deg, rgba(125,211,252,0) 0%, rgba(125,211,252,0.65) 50%, rgba(255,255,255,0.92) 75%, rgba(56,189,248,0) 100%);
  --fs-header-bg: rgba(10, 18, 30, 0.74);
  --fs-header-border: rgba(210, 236, 255, 0.36);
  --fs-header-ink: #e0f2fe;
  --fs-beacon-color: rgba(125, 211, 252, 0.88);
  --fs-beacon-glow: rgba(56, 189, 248, 0.45);
}
.fs-stack[data-kit-style="glass"] .fs-plate {
  border: 1px solid rgba(210, 236, 255, 0.38);
  border-radius: 10px;
  background: rgba(10, 18, 30, 0.72);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.42), inset 0 1.5px 0 rgba(255, 255, 255, 0.46);
  backdrop-filter: var(--kit-glass-blur, blur(4px));
  -webkit-backdrop-filter: var(--kit-glass-blur, blur(4px));
}
.fs-stack[data-kit-style="glass"] .fs-plate[data-state="partial"] {
  border-color: rgba(125, 211, 252, 0.78);
  box-shadow: 0 8px 20px rgba(0,0,0,0.42), 0 0 14px rgba(56,189,248,0.34), inset 0 1.5px 0 rgba(255,255,255,0.55);
}
.fs-stack[data-kit-style="glass"] .fs-plate[data-state="done"],
.fs-stack[data-kit-style="glass"] .fs-plate[data-state="leaving"] {
  border-color: rgba(186, 230, 253, 0.95);
  box-shadow: 0 0 20px rgba(56,189,248,0.65), inset 0 1.5px 0 rgba(255,255,255,0.85);
}

/* TERMINAL (and Rune fallback on pre-themes-v2 trees): obsidian TUI + phosphor green digital shards */
.fs-stack[data-kit-style="terminal"],
.fs-stack[data-kit-style="rune"] {
  --fs-title-font: var(--font-jetbrains-mono, 'JetBrains Mono', ui-monospace, Consolas, monospace);
  --fs-ui-font: var(--font-jetbrains-mono, 'JetBrains Mono', ui-monospace, Consolas, monospace);
  --fs-title-ink: #9bf6b8;
  --fs-sub-ink: #fbbf24;
  --fs-key-bg: #07140c;
  --fs-key-border: rgba(34, 197, 94, 0.62);
  --fs-key-ink: #86efac;
  --fs-key-lit-bg: #22c55e;
  --fs-key-lit-border: #bbf7d0;
  --fs-key-lit-ink: #041108;
  --fs-charge-grad: linear-gradient(90deg, rgba(34,197,94,0.28), rgba(74,222,128,0.55) 60%, rgba(251,191,36,0.52));
  --fs-crack-core: #ecfdf5;
  --fs-crack-glow: #22c55e;
  --fs-blast-grad: radial-gradient(circle, rgba(220,252,231,0.95) 0%, rgba(34,197,94,0.72) 45%, rgba(21,128,61,0.22) 74%, transparent 86%);
  --fs-ring-color: #4ade80;
  --fs-shard-bg: linear-gradient(135deg, #4ade80 0%, #15803d 65%, #052e16 100%);
  --fs-shard-edge: inset 0 0 0 1px #bbf7d0, 0 0 10px rgba(34, 197, 94, 0.8);
  --fs-spark-a: #4ade80;
  --fs-spark-b: #fbbf24;
  --fs-melt-grad: linear-gradient(180deg, rgba(34,197,94,0) 0%, rgba(74,222,128,0.72) 48%, rgba(220,252,231,0.94) 74%, rgba(34,197,94,0) 100%);
  --fs-header-bg: #050b07;
  --fs-header-border: #22c55e;
  --fs-header-ink: #86efac;
  --fs-beacon-color: #4ade80;
  --fs-beacon-glow: rgba(34, 197, 94, 0.5);
}
.fs-stack[data-kit-style="terminal"] .fs-plate,
.fs-stack[data-kit-style="rune"] .fs-plate {
  border: 1px solid #22c55e;
  border-radius: 0;
  background: #050b07;
  box-shadow: inset 0 0 0 1px rgba(34, 197, 94, 0.2), 0 6px 16px rgba(0, 0, 0, 0.65);
}
.fs-stack[data-kit-style="terminal"] .fs-plate[data-state="partial"],
.fs-stack[data-kit-style="rune"] .fs-plate[data-state="partial"] {
  border-color: #fbbf24;
  box-shadow: inset 0 0 0 1px rgba(251, 191, 36, 0.35), 0 0 12px rgba(34, 197, 94, 0.38);
}
.fs-stack[data-kit-style="terminal"] .fs-plate[data-state="done"],
.fs-stack[data-kit-style="terminal"] .fs-plate[data-state="leaving"],
.fs-stack[data-kit-style="rune"] .fs-plate[data-state="done"],
.fs-stack[data-kit-style="rune"] .fs-plate[data-state="leaving"] {
  border-color: #bbf7d0;
  box-shadow: inset 0 0 0 1px rgba(187, 247, 208, 0.6), 0 0 18px rgba(74, 222, 128, 0.65);
}

/* ── Zero-Reflow Absolute Slot Container ── */
.fs-cards-wrap {
  position: relative;
  width: var(--fs-card-w);
  height: calc(5 * var(--fs-stride) - 5px);
}
.fs-slot {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: var(--fs-card-h);
  z-index: 1;
  transform: translate3d(0, calc(var(--slot, 0) * var(--fs-stride)), 0);
  transition: transform 300ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}
.fs-slot[data-elevated="1"] { z-index: 5; }

/* Card root holds outer explosion shards/sparks (overflow:visible); inner .fs-plate buzzes + melts */
.fs-card {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.fs-plate {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: visible;
  will-change: transform, opacity;
  transition: filter 180ms ease-out, border-color 180ms ease-out, box-shadow 180ms ease-out;
}
.fs-card[data-intro="1"] .fs-plate {
  animation: fsCardEnter 380ms cubic-bezier(0.22, 1, 0.36, 1) var(--enter-delay, 0ms) both;
}
.fs-card[data-anim="complete"] .fs-plate {
  animation: fsEpicBuzzExplodeMelt 1180ms cubic-bezier(0.2, 0.9, 0.3, 1) forwards;
}

/* Inner clip for progress fill, charge flood, fracture cracks, and meltout curtain */
.fs-plate-clip {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  overflow: hidden;
  pointer-events: none;
}

.fs-fill-wash {
  position: absolute;
  inset: 0;
  transform-origin: left center;
  background: var(--fs-charge-grad);
  opacity: 0.48;
  will-change: transform;
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
}
.fs-charge-surge {
  position: absolute;
  inset: 0;
  transform-origin: left center;
  background: var(--fs-charge-grad);
  will-change: transform, opacity;
  animation: fsChargeSurge 600ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

/* Sculpted SVG crack fracture overlay that ignites white-hot right before detonation */
.fs-cracks {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 4;
  opacity: 0;
  will-change: transform, opacity;
  animation: fsCrackIgnite 640ms ease-in forwards;
}

/* Molten meltout wave sweeping top-to-bottom as the shattered plate dissolves */
.fs-melt-wave {
  position: absolute;
  left: -8%;
  right: -8%;
  top: -100%;
  height: 140%;
  z-index: 5;
  background: var(--fs-melt-grad);
  pointer-events: none;
  will-change: transform, opacity;
  animation: fsMeltSweep 520ms ease-in 580ms both;
}

/* Foreground single-line content */
.fs-card-body {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 100%;
  padding: 0 7px;
}
.fs-stack[data-kit-style="forged"] .fs-card-body { padding: 0 4px; }

.fs-picto {
  flex: none;
  width: 22px;
  height: 22px;
  object-fit: contain;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.7));
  pointer-events: none;
}

.fs-title {
  font-family: var(--fs-title-font);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  line-height: 1;
  color: var(--fs-title-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.fs-action-tag {
  flex: none;
  margin-left: auto;
  padding: 2px 5px;
  border-radius: 3px;
  border: 1px solid var(--fs-key-border);
  background: var(--fs-key-bg);
  color: var(--fs-key-ink);
  font-family: var(--fs-ui-font);
  font-size: 8px;
  font-weight: 700;
  letter-spacing: 0.04em;
  line-height: 1.05;
  text-transform: uppercase;
  white-space: nowrap;
}
.fs-stack[data-kit-style="terminal"] .fs-action-tag,
.fs-stack[data-kit-style="rune"] .fs-action-tag { border-radius: 0; }

.fs-keycaps {
  flex: none;
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 2px;
}
.fs-keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  border-radius: 3px;
  font-family: var(--fs-ui-font);
  font-size: 8.5px;
  font-weight: 800;
  line-height: 1;
  border: 1px solid var(--fs-key-border);
  background: var(--fs-key-bg);
  color: var(--fs-key-ink);
  opacity: 0.72;
  transition: opacity 140ms ease-out, border-color 140ms ease-out, color 140ms ease-out, background 140ms ease-out;
}
.fs-stack[data-kit-style="terminal"] .fs-keycap,
.fs-stack[data-kit-style="rune"] .fs-keycap { border-radius: 0; }
.fs-keycap[data-lit="1"] {
  opacity: 1;
  border-color: var(--fs-key-lit-border);
  background: var(--fs-key-lit-bg);
  color: var(--fs-key-lit-ink);
  animation: fsKeyPop 220ms ease-out both;
}

.fs-phone-sub {
  display: block;
  font-family: var(--fs-ui-font);
  font-size: 8px;
  font-weight: 600;
  line-height: 1.05;
  color: var(--fs-sub-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Sleek bottom progress bar on MOVE */
.fs-progress-track {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2.5px;
  background: rgba(0, 0, 0, 0.28);
}
.fs-progress-fill {
  position: absolute;
  inset: 0;
  transform-origin: left center;
  background: linear-gradient(90deg, #f59e0b 0%, #34d399 100%);
  will-change: transform;
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
}

/* Intro beacon & glint */
.fs-intro-beacon {
  position: absolute;
  inset: -7px;
  border-radius: 10px;
  border: 1.5px solid var(--fs-beacon-color);
  box-shadow: 0 0 20px var(--fs-beacon-glow);
  pointer-events: none;
  animation: fsIntroBeacon 740ms ease-out 320ms 2 both;
}
.fs-glint {
  position: absolute;
  inset: -10% -25%;
  width: 45%;
  background: linear-gradient(90deg, transparent, rgba(255, 248, 224, 0.55), transparent);
  pointer-events: none;
  opacity: 0;
  animation: fsIntroGlint 480ms ease-out var(--glint-delay, 380ms) 1 both;
}

/* ── Detonation VFX Layer (outside .fs-plate so shards & sparks persist as plate melts away) ── */
.fs-vfx-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: visible;
  z-index: 8;
}
.fs-blast-flash {
  position: absolute;
  inset: -18px;
  border-radius: 18px;
  background: var(--fs-blast-grad);
  opacity: 0;
  will-change: transform, opacity;
  animation: fsBlastFlash 380ms ease-out 560ms both;
}
.fs-blast-ring {
  position: absolute;
  inset: -4px;
  border-radius: 10px;
  border: 2px solid var(--fs-ring-color);
  opacity: 0;
  will-change: transform, opacity;
  animation: fsBlastRing 440ms cubic-bezier(0.16, 1, 0.3, 1) 565ms both;
}
.fs-shard {
  position: absolute;
  background: var(--fs-shard-bg);
  box-shadow: var(--fs-shard-edge);
  opacity: 0;
  will-change: transform, opacity;
  animation: fsShardBurst 560ms cubic-bezier(0.15, 0.88, 0.3, 1) var(--s-delay, 560ms) both;
}
.fs-stack[data-kit-style="terminal"] .fs-shard,
.fs-stack[data-kit-style="rune"] .fs-shard {
  clip-path: none !important;
  border-radius: 0;
}
.fs-spark {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 8px;
  height: 2.5px;
  margin-left: -4px;
  margin-top: -1.25px;
  border-radius: 99px;
  opacity: 0;
  will-change: transform, opacity;
  animation: fsSparkShoot 480ms cubic-bezier(0.16, 1, 0.3, 1) var(--p-delay, 555ms) both;
}
.fs-xp-pop {
  position: absolute;
  right: 6px;
  top: -10px;
  z-index: 9;
  font-family: var(--fs-title-font);
  font-size: 11px;
  font-weight: 800;
  color: #fde047;
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.95);
  pointer-events: none;
  animation: fsXpRise 860ms ease-out 520ms both;
}

/* Deterministic freeze states for still proofs */
.fs-stack[data-freeze="1"] .fs-intro-beacon { animation: none; opacity: 0.72; transform: scale(1.04, 1.02); }
.fs-stack[data-freeze="1"][data-freeze-stage="buzz"] .fs-plate[data-state="done"] { animation: none; transform: translate3d(-4px, -1px, 0) scale(1.07) rotate(-1.6deg); }
.fs-stack[data-freeze="1"][data-freeze-stage="buzz"] .fs-cracks { animation: none; opacity: 0.96; }
.fs-stack[data-freeze="1"][data-freeze-stage="buzz"] .fs-charge-surge { animation: none; opacity: 0.85; transform: scaleX(1); }
.fs-stack[data-freeze="1"][data-freeze-stage="explode"] .fs-plate[data-state="done"] { animation: none; transform: translate3d(0, 4px, 0) scale(1.05, 0.72); opacity: 0.72; }
.fs-stack[data-freeze="1"][data-freeze-stage="explode"] .fs-cracks { animation: none; opacity: 1; }
.fs-stack[data-freeze="1"][data-freeze-stage="explode"] .fs-blast-flash { animation: none; opacity: 0.72; transform: scale(1.18); }
.fs-stack[data-freeze="1"][data-freeze-stage="explode"] .fs-blast-ring { animation: none; opacity: 0.78; transform: scale(1.22, 1.55); }
.fs-stack[data-freeze="1"][data-freeze-stage="explode"] .fs-shard { animation: none; opacity: 0.95; transform: translate3d(calc(var(--tx) * 0.52), calc(var(--ty1) * 0.52), 0) rotate(calc(var(--rot) * 0.5)) scale(1.05); }
.fs-stack[data-freeze="1"][data-freeze-stage="explode"] .fs-spark { animation: none; opacity: 0.95; transform: translate3d(calc(var(--tx) * 0.65), calc(var(--ty) * 0.65), 0) rotate(var(--rot)) scale(1); }
.fs-stack[data-freeze="1"][data-freeze-stage="explode"] .fs-xp-pop { animation: none; opacity: 1; transform: translate3d(0, -6px, 0); }
.fs-stack[data-freeze="1"][data-freeze-stage="melt"] .fs-plate[data-state="done"],
.fs-stack[data-freeze="1"][data-freeze-stage="melt"] .fs-plate[data-state="leaving"] { animation: none; transform: translate3d(0, 14px, 0) scale(0.86, 0.22) skewX(6deg); opacity: 0.34; }
.fs-stack[data-freeze="1"][data-freeze-stage="melt"] .fs-shard { animation: none; opacity: 0.55; transform: translate3d(var(--tx), var(--ty2), 0) rotate(var(--rot)) scale(0.42); }

/* ── GPU-ONLY Keyframes (transform + opacity ONLY) ── */
@keyframes fsCardEnter {
  0%   { transform: translate3d(44px, -4px, 0) scale(0.92); opacity: 0; }
  68%  { transform: translate3d(-3px, 0, 0) scale(1.02); opacity: 1; }
  100% { transform: translate3d(0, 0, 0) scale(1); opacity: 1; }
}
@keyframes fsIntroBeacon {
  0%   { transform: scale(0.97, 0.98); opacity: 0; }
  25%  { opacity: 0.82; }
  100% { transform: scale(1.08, 1.04); opacity: 0; }
}
@keyframes fsIntroGlint {
  0%   { transform: translate3d(-140%, 0, 0) skewX(-22deg); opacity: 0; }
  20%  { opacity: 0.85; }
  80%  { opacity: 0.85; }
  100% { transform: translate3d(260%, 0, 0) skewX(-22deg); opacity: 0; }
}
@keyframes fsKeyPop {
  0%   { transform: scale(1); }
  45%  { transform: scale(1.28); }
  100% { transform: scale(1); }
}

/* 1.2s Master Choreography: Charge (0–20%) -> Escalating Buzz (20–48%) -> Explosion Impact (50%) -> Meltout (52–100%) */
@keyframes fsEpicBuzzExplodeMelt {
  0%   { transform: translate3d(0, 0, 0) scale(1) rotate(0deg); opacity: 1; }
  14%  { transform: translate3d(0, 0, 0) scale(1.045) rotate(0deg); opacity: 1; }
  /* Escalating buzz: faster & wider jitter */
  21%  { transform: translate3d(-2px, -0.5px, 0) scale(1.05) rotate(-0.7deg); opacity: 1; }
  25%  { transform: translate3d(2.5px, 0.5px, 0) scale(1.055) rotate(0.8deg); opacity: 1; }
  29%  { transform: translate3d(-3px, 1px, 0) scale(1.06) rotate(-1.1deg); opacity: 1; }
  33%  { transform: translate3d(3.5px, -1px, 0) scale(1.07) rotate(1.3deg); opacity: 1; }
  37%  { transform: translate3d(-4.5px, 1px, 0) scale(1.08) rotate(-1.7deg); opacity: 1; }
  41%  { transform: translate3d(5px, -1.5px, 0) scale(1.09) rotate(1.9deg); opacity: 1; }
  45%  { transform: translate3d(-5.5px, 1.5px, 0) scale(1.105) rotate(-2.2deg); opacity: 1; }
  48%  { transform: translate3d(4px, -1px, 0) scale(1.13) rotate(1.8deg); opacity: 1; }
  /* 50% = DETONATION snap -> molten meltout downward */
  54%  { transform: translate3d(0, 3px, 0) scale(1.09, 0.78) skewX(-3deg); opacity: 0.92; }
  66%  { transform: translate3d(0, 9px, 0) scale(1.02, 0.44) skewX(5deg); opacity: 0.68; }
  82%  { transform: translate3d(0, 17px, 0) scale(0.82, 0.14) skewX(-6deg); opacity: 0.28; }
  100% { transform: translate3d(0, 24px, 0) scale(0.55, 0.02) skewX(4deg); opacity: 0; }
}
@keyframes fsChargeSurge {
  0%   { transform: scaleX(0); opacity: 0.25; }
  38%  { transform: scaleX(1); opacity: 0.78; }
  92%  { transform: scaleX(1); opacity: 0.96; }
  100% { transform: scaleX(1); opacity: 0; }
}
@keyframes fsCrackIgnite {
  0%   { opacity: 0; transform: scale(0.96); }
  25%  { opacity: 0.22; transform: scale(0.99); }
  58%  { opacity: 0.68; transform: scale(1.01); }
  88%  { opacity: 1; transform: scale(1.03); }
  100% { opacity: 0; transform: scale(1.12); }
}
@keyframes fsMeltSweep {
  0%   { transform: translate3d(0, 0, 0); opacity: 0; }
  22%  { opacity: 0.95; }
  100% { transform: translate3d(0, 210%, 0); opacity: 0; }
}
@keyframes fsBlastFlash {
  0%   { transform: scale(0.45); opacity: 0; }
  16%  { transform: scale(1.16); opacity: 1; }
  100% { transform: scale(1.58); opacity: 0; }
}
@keyframes fsBlastRing {
  0%   { transform: scale(0.82, 0.72); opacity: 0.95; }
  100% { transform: scale(1.56, 2.35); opacity: 0; }
}
@keyframes fsShardBurst {
  0%   { transform: translate3d(0, 0, 0) rotate(0deg) scale(1.05); opacity: 0; }
  10%  { opacity: 1; }
  48%  { transform: translate3d(calc(var(--tx) * 0.68), var(--ty1), 0) rotate(calc(var(--rot) * 0.55)) scale(0.96); opacity: 0.98; }
  100% { transform: translate3d(var(--tx), var(--ty2), 0) rotate(var(--rot)) scale(0.22); opacity: 0; }
}
@keyframes fsSparkShoot {
  0%   { transform: translate3d(0, 0, 0) rotate(var(--rot)) scale(1.3); opacity: 0; }
  12%  { opacity: 1; }
  72%  { opacity: 0.92; }
  100% { transform: translate3d(var(--tx), var(--ty), 0) rotate(var(--rot)) scale(0.12); opacity: 0; }
}
@keyframes fsXpRise {
  0%   { transform: translate3d(0, 8px, 0) scale(0.85); opacity: 0; }
  25%  { transform: translate3d(0, -2px, 0) scale(1.12); opacity: 1; }
  100% { transform: translate3d(0, -20px, 0) scale(0.95); opacity: 0; }
}

/* ── Phone Compact Geometry (<= 700px): 34px tall, single current box only ── */
@media (max-width: 700px) {
  .fs-stack {
    --fs-card-w: min(172px, calc(100vw - 124px));
    --fs-card-h: 34px;
    --fs-stride: 38px;
  }
  .fs-cards-wrap { height: 36px; }
  .fs-card-body { padding: 0 5px; gap: 5px; }
  .fs-picto { width: 18px; height: 18px; }
  .fs-title { font-size: 9.5px; letter-spacing: 0.06em; }
  .fs-action-tag { font-size: 7.5px; padding: 1px 4px; }
}

/* ── Reduced Motion: plain clean opacity fade, zero buzz/cracks/shards/melt ── */
@media (prefers-reduced-motion: reduce) {
  .fs-slot { transition: none !important; }
  .fs-plate, .fs-intro-beacon, .fs-glint, .fs-keycap, .fs-charge-surge,
  .fs-cracks, .fs-melt-wave, .fs-blast-flash, .fs-blast-ring, .fs-shard, .fs-spark, .fs-xp-pop {
    animation: none !important;
  }
  .fs-intro-beacon, .fs-glint, .fs-cracks, .fs-melt-wave, .fs-blast-flash, .fs-blast-ring, .fs-shard, .fs-spark {
    opacity: 0 !important;
  }
  .fs-card[data-anim="complete"] .fs-plate,
  .fs-card[data-exiting="1"] .fs-plate {
    transition: opacity 220ms ease-out !important;
    opacity: 0 !important;
  }
}
`

export function NewcomerMissionList({ preview }: { preview?: NewcomerMissionPreview } = {}) {
  const quests: FirstQuests = useSyncExternalStore(subscribeFirstQuests, getFirstQuests, getFirstQuests)
  const anorak = useSyncExternalStore(subscribeWelcomeAnorak, getWelcomeAnorakState, getWelcomeAnorakState)
  const observedDevice = useSyncExternalStore(subscribePointerDeviceKind, getPointerDeviceKind, () => 'unknown' as PointerDeviceKind)
  const touch = useIsMobileOasis()
  const codes = useControlCodes() as Record<string, string>
  const liveKitStyle = useKitStyle()
  const kitStyle: MissionThemeStyle = preview?.kitStyle ?? liveKitStyle

  const device: PointerDeviceKind = preview?.device ?? (touch ? 'phone' : observedDevice)
  const isPhone = device === 'phone'

  const keys: MissionKeyLabels = useMemo(() => ({
    forward: keyShort(codes['walk-forward'] || controlCode('walk-forward') || 'KeyW') || 'W',
    left: keyShort(codes['walk-left'] || controlCode('walk-left') || 'KeyA') || 'A',
    back: keyShort(codes['walk-back'] || controlCode('walk-back') || 'KeyS') || 'S',
    right: keyShort(codes['walk-right'] || controlCode('walk-right') || 'KeyD') || 'D',
    run: stepKeyName(controlCodes('run'), keyShort),
    jump: stepKeyName(controlCodes('jump'), keyShort),
    use: stepKeyName(controlCodes('use'), keyShort),
  }), [codes])

  const [phases, setPhases] = useState<Record<NewcomerMissionId, BoxPhase>>(() => {
    const init = {} as Record<NewcomerMissionId, BoxPhase>
    for (const id of NEWCOMER_MISSIONS) {
      init[id] = quests.basics.includes(id) ? 'gone' : 'waiting'
    }
    return init
  })
  const timers = useRef<number[]>([])
  const mobileHalfTicked = useRef(false)
  const [paidStep, setPaidStep] = useState<NewcomerMissionId | null>(null)
  const [introActive, setIntroActive] = useState(() => !preview && quests.basics.length === 0)

  // Preload verified CC0 sounds once on mount + fire gentle intro sound.
  useEffect(() => {
    if (preview) return
    preloadFirstStepsAudio()
    if (!introActive) return
    playMissionIntroCue()
    const t = window.setTimeout(() => setIntroActive(false), INTRO_MS)
    return () => window.clearTimeout(t)
  }, [preview, introActive])

  // Ascending MOVE progress ticks (desktop W/A/S/D) + paid +25 XP badge.
  useEffect(() => {
    if (preview) return
    const onMoveTick = (event: Event) => {
      const count = (event as CustomEvent<{ count?: number }>).detail?.count ?? 0
      if (count > 0 && count < 4) playMoveProgressTick(count)
    }
    const onPaid = (event: Event) => {
      const step = (event as CustomEvent<{ step?: NewcomerMissionId }>).detail?.step
      if (step && NEWCOMER_MISSIONS.includes(step)) {
        setPaidStep(step)
        const t = window.setTimeout(() => setPaidStep(cur => (cur === step ? null : cur)), 1350)
        timers.current.push(t)
      }
    }
    window.addEventListener('oasis:quest-move-progress', onMoveTick)
    window.addEventListener('oasis:quest-step-paid', onPaid)
    return () => {
      window.removeEventListener('oasis:quest-move-progress', onMoveTick)
      window.removeEventListener('oasis:quest-step-paid', onPaid)
    }
  }, [preview])

  // Mobile single midpoint tick at 50% MOVE progress.
  useEffect(() => {
    if (preview || !isPhone) return
    if (quests.moveFraction >= 0.5 && quests.moveFraction < 1 && !mobileHalfTicked.current) {
      mobileHalfTicked.current = true
      playMoveProgressTick(2)
    } else if (quests.moveFraction === 0) {
      mobileHalfTicked.current = false
    }
  }, [preview, isPhone, quests.moveFraction])

  // Transition newly completed boxes through the 1.2s epic sequence:
  // waiting -> done (charge + buzz + cracks + shard explosion + meltout) -> leaving (slot shift at 940ms) -> gone (1260ms).
  useEffect(() => {
    if (preview) return
    setPhases(prev => {
      let changed = false
      const next = { ...prev }
      const allFiveDone = NEWCOMER_MISSIONS.every(id => quests.basics.includes(id))
      for (const id of NEWCOMER_MISSIONS) {
        const isDone = quests.basics.includes(id)
        if (isDone && prev[id] === 'waiting') {
          changed = true
          next[id] = 'done'
          playMissionCompleteSfx(allFiveDone)
          const tShift = window.setTimeout(() => {
            setPhases(cur => (cur[id] === 'done' ? { ...cur, [id]: 'leaving' } : cur))
          }, SLOT_SHIFT_MS)
          const tGone = window.setTimeout(() => {
            setPhases(cur => (cur[id] === 'done' || cur[id] === 'leaving' ? { ...cur, [id]: 'gone' } : cur))
          }, UNMOUNT_MS)
          timers.current.push(tShift, tGone)
        } else if (!isDone && prev[id] !== 'waiting') {
          cancelFirstStepsAudio()
          for (const t of timers.current) window.clearTimeout(t)
          timers.current = []
          changed = true
          next[id] = 'waiting'
        }
      }
      return changed ? next : prev
    })
  }, [quests.basics, preview])

  useEffect(() => () => {
    cancelFirstStepsAudio()
    for (const t of timers.current) window.clearTimeout(t)
    timers.current = []
  }, [])

  const effectivePhases: Record<NewcomerMissionId, BoxPhase> = useMemo(() => {
    if (!preview?.phases) return phases
    return { ...phases, ...preview.phases }
  }, [phases, preview])

  const moveDirs = preview?.moveDirs ?? quests.moveDirs
  const moveFraction = preview?.moveFraction ?? quests.moveFraction
  const showIntro = preview ? preview.showIntroSweep === true : introActive
  const greetingOpen = preview ? preview.greetingOpen === true : anorak.greetingOpen
  const shownPaidStep = preview?.paidXpStep !== undefined ? preview.paidXpStep : paidStep

  // Desktop shows the full compact stack; phone shows ONLY the current step ("1 of 5") so Anorak stays clear.
  const remainingMissions = NEWCOMER_MISSIONS.filter(id => effectivePhases[id] !== 'gone')
  useEffect(() => {
    if (preview) return
    if (quests.active && !greetingOpen && isNewcomerChecklistComplete(quests) && remainingMissions.length === 0) {
      closeFirstQuests()
    }
  }, [preview, quests, greetingOpen, remainingMissions.length])

  const visibleMissions = useMemo(() => {
    if (!isPhone) return remainingMissions
    const active = remainingMissions.find(id => effectivePhases[id] === 'done' || effectivePhases[id] === 'leaving')
      ?? remainingMissions[0]
    return active ? [active] : []
  }, [isPhone, remainingMissions, effectivePhases])

  const doneCount = NEWCOMER_MISSIONS.filter(id => effectivePhases[id] !== 'waiting').length
  const currentStepNum = Math.min(NEWCOMER_MISSIONS.length, NEWCOMER_MISSIONS.filter(id => effectivePhases[id] === 'gone').length + 1)
  const showStack = Boolean(preview) || (quests.active && quests.choice === 'steps' && visibleMissions.length > 0)

  const slotFor = useMemo(() => {
    const map = {} as Record<NewcomerMissionId, number>
    let activeSlot = 0
    for (const id of visibleMissions) {
      map[id] = activeSlot
      if (effectivePhases[id] !== 'leaving') activeSlot += 1
    }
    return map
  }, [visibleMissions, effectivePhases])

  if (!showStack && !greetingOpen) return null

  const dirKeyLabel: Record<MoveDirection, string> = {
    forward: keys.forward,
    left: keys.left,
    back: keys.back,
    right: keys.right,
  }

  return (
    <>
      <style>{MISSION_CSS}</style>

      {showStack && (
        <div
          className={
            'fs-stack pointer-events-none fixed z-[calc(var(--z-hud)_+_14)] flex flex-col items-end select-none ' +
            (isPhone ? 'right-[10px] top-[calc(var(--oasis-mobile-top-right-clear,96px)_+_22px)]' : 'right-[164px] top-4')
          }
          data-first-quests="newcomer-steps"
          data-kit-style={kitStyle}
          data-newcomer-device={device}
          data-freeze={preview?.freezeMotion ? '1' : undefined}
          data-freeze-stage={preview?.freezeStage ?? (preview?.freezeMotion ? 'explode' : undefined)}
          role="status"
          aria-live="polite"
        >
          {/* Slim header pill matching active theme */}
          <div
            className="mb-1.5 flex h-[19px] w-full items-center justify-between gap-2 px-2"
            style={{
              background: 'var(--fs-header-bg)',
              border: '1px solid var(--fs-header-border)',
              borderRadius: kitStyle === 'terminal' ? 0 : kitStyle === 'glass' ? 8 : 3,
              color: 'var(--fs-header-ink)',
            }}
          >
            <span className="text-[9px] font-bold uppercase tracking-[0.12em]" style={{ fontFamily: 'var(--fs-title-font)' }}>
              {isPhone ? `${currentStepNum} of ${NEWCOMER_MISSIONS.length}` : `First steps · ${doneCount}/${NEWCOMER_MISSIONS.length}`}
            </span>
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={e => e.preventDefault()}
              onClick={e => {
                e.stopPropagation()
                cancelFirstStepsAudio()
                skipAllQuests()
                ;(e.currentTarget as HTMLButtonElement).blur()
              }}
              data-first-quests-skip-all=""
              className="pointer-events-auto rounded px-1 text-[9px] font-bold opacity-75 transition hover:opacity-100"
            >
              Skip
            </button>
          </div>

          <div className="fs-cards-wrap">
            {showIntro && <div className="fs-intro-beacon" aria-hidden data-newcomer-intro-sweep="" />}

            {visibleMissions.map((id, idx) => {
              const phase = effectivePhases[id]
              const isMove = id === 'move'
              const isDoneOrLeaving = phase === 'done' || phase === 'leaving'
              const pct = isDoneOrLeaving
                ? 1
                : isMove
                  ? (isPhone ? moveFraction : moveDirs.length / MOVE_DIRECTIONS.length)
                  : 0
              const visualState = isDoneOrLeaving ? phase : (isMove && pct > 0 ? 'partial' : 'waiting')
              const hint = missionHintText(id, device, keys)
              const slot = slotFor[id] ?? idx

              return (
                <div
                  key={id}
                  className="fs-slot"
                  data-elevated={isDoneOrLeaving ? '1' : undefined}
                  style={{ ['--slot' as string]: slot }}
                >
                  <div
                    className="fs-card"
                    data-mission-box={id}
                    data-nm-phase={phase}
                    data-state={visualState}
                    data-intro={showIntro && !preview?.freezeMotion ? '1' : undefined}
                    data-anim={!preview?.freezeMotion && isDoneOrLeaving ? 'complete' : undefined}
                    data-exiting={phase === 'leaving' ? '1' : undefined}
                    title={hint}
                    style={{ ['--enter-delay' as string]: `${idx * 55}ms` }}
                  >
                    <div className="fs-plate" data-state={visualState}>
                      {/* Clipped interior: progress wash, charge surge, glowing cracks, meltout curtain */}
                      <div className="fs-plate-clip">
                        {isMove && pct > 0 && !isDoneOrLeaving && (
                          <div className="fs-fill-wash" style={{ transform: `scaleX(${Math.min(1, pct)})` }} />
                        )}
                        {isDoneOrLeaving && <div className="fs-charge-surge" />}
                        {showIntro && (
                          <div className="fs-glint" style={{ ['--glint-delay' as string]: `${380 + idx * 75}ms` }} />
                        )}
                        {isDoneOrLeaving && (
                          <>
                            <svg className="fs-cracks" viewBox="0 0 184 40" preserveAspectRatio="none" aria-hidden="true">
                              <g fill="none" stroke="var(--fs-crack-glow)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" opacity="0.65">
                                <path d="M92 20 L70 11 L46 16 L18 4 M92 20 L66 29 L34 25 L8 37 M92 20 L118 10 L144 15 L176 3 M92 20 L122 30 L152 24 L178 38 M92 20 L88 2 M92 20 L98 39" />
                              </g>
                              <g fill="none" stroke="var(--fs-crack-core)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M92 20 L70 11 L46 16 L18 4 M92 20 L66 29 L34 25 L8 37 M92 20 L118 10 L144 15 L176 3 M92 20 L122 30 L152 24 L178 38 M92 20 L88 2 M92 20 L98 39" />
                              </g>
                            </svg>
                            <div className="fs-melt-wave" />
                          </>
                        )}
                        {isMove && !isDoneOrLeaving && (
                          <div className="fs-progress-track">
                            <div className="fs-progress-fill" style={{ transform: `scaleX(${Math.min(1, pct)})` }} />
                          </div>
                        )}
                      </div>

                      {/* Compact single-line body: painted pictogram + title + inline keys/action */}
                      <div className="fs-card-body">
                        <img
                          src={MISSION_PICTOGRAMS[id]}
                          alt=""
                          aria-hidden="true"
                          className="fs-picto"
                          width={22}
                          height={22}
                          draggable={false}
                        />
                        {isPhone ? (
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="fs-title">{TITLES[id]}</span>
                              {isMove && !isDoneOrLeaving && (
                                <span className="text-[8.5px] font-bold opacity-85" data-move-pct="" style={{ color: 'var(--fs-sub-ink)' }}>
                                  {Math.round(pct * 100)}%
                                </span>
                              )}
                            </div>
                            <span className="fs-phone-sub">{isDoneOrLeaving ? 'Done!' : hint}</span>
                          </div>
                        ) : (
                          <>
                            <span className="fs-title">{TITLES[id]}</span>
                            {isMove ? (
                              <>
                                <span className="sr-only" data-move-pct="">{Math.round(pct * 100)}%</span>
                                <div className="fs-keycaps" data-move-keys="">
                                  {MOVE_DIRECTIONS.map(dir => (
                                    <span
                                      key={dir}
                                      className="fs-keycap"
                                      data-move-dir={dir}
                                      data-lit={isDoneOrLeaving || moveDirs.includes(dir) ? '1' : '0'}
                                    >
                                      {dirKeyLabel[dir]}
                                    </span>
                                  ))}
                                </div>
                              </>
                            ) : (
                              <span className="fs-action-tag">{compactKeyBadge(id, device, keys)}</span>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Theme-material shard explosion + sparks layer (persists as plate melts away) */}
                    {isDoneOrLeaving && (
                      <div className="fs-vfx-layer" aria-hidden="true">
                        <div className="fs-blast-flash" />
                        <div className="fs-blast-ring" />
                        {SHARDS.map((s, i) => (
                          <span
                            key={`s-${i}`}
                            className="fs-shard"
                            style={{
                              left: s.x,
                              top: s.y,
                              width: s.w,
                              height: s.h,
                              clipPath: s.clip,
                              ['--tx' as string]: s.tx,
                              ['--ty1' as string]: s.ty1,
                              ['--ty2' as string]: s.ty2,
                              ['--rot' as string]: s.rot,
                              ['--s-delay' as string]: `${s.delay}ms`,
                            }}
                          />
                        ))}
                        {SPARKS.map((p, i) => (
                          <span
                            key={`p-${i}`}
                            className="fs-spark"
                            style={{
                              background: i % 2 === 0 ? 'var(--fs-spark-a)' : 'var(--fs-spark-b)',
                              ['--tx' as string]: p.tx,
                              ['--ty' as string]: p.ty,
                              ['--rot' as string]: p.rot,
                              ['--p-delay' as string]: `${p.delay}ms`,
                            }}
                          />
                        ))}
                      </div>
                    )}

                    {shownPaidStep === id && (
                      <span className="fs-xp-pop" data-nm-xp-pop={id}>+25 XP</span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Anorak's one welcome line (until his full script is agreed) */}
      {greetingOpen && (
        <div
          className="pointer-events-none fixed inset-x-0 bottom-20 z-[calc(var(--z-hud)_+_18)] flex justify-center px-4 max-[700px]:bottom-[190px]"
          data-anorak-welcome-dialog=""
          role="dialog"
          aria-label="Anorak"
        >
          <div className="pointer-events-auto w-full max-w-[440px]">
            <KitPanel title="Anorak">
              <p className="text-[13.5px] leading-relaxed text-amber-50/95">{ANORAK_WELCOME_LINE}</p>
              <div className="mt-3 flex justify-end">
                <KitButton
                  variant="primary"
                  tabIndex={-1}
                  onMouseDown={e => e.preventDefault()}
                  onClick={e => {
                    e.stopPropagation()
                    dismissWelcomeAnorakGreeting()
                    ;(e.currentTarget as HTMLButtonElement).blur()
                  }}
                  data-anorak-welcome-close=""
                >
                  Let&apos;s go
                </KitButton>
              </div>
            </KitPanel>
          </div>
        </div>
      )}
    </>
  )
}
